package main

import (
	"context"
	"log"
	"net"
	"net/netip"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

// name answers for kashi-xxxxxxxx.local (mDNS), so that a phone finds the box again after the home's
// router gave it another address. [addr] is the box's own one now, told by the app: Android lets no
// program ask for it.
func name(host string, addr *atomic.Pointer[netip.Addr]) {
	group := netip.MustParseAddr("224.0.0.251")
	for ; ; time.Sleep(3 * time.Second) {
		at := addr.Load()
		if at == nil {
			continue
		}
		lc := net.ListenConfig{Control: func(_, _ string, c syscall.RawConn) (err error) {
			e := c.Control(func(fd uintptr) { err = share(int(fd)) }) // Android's own mDNS is there too
			if e != nil {
				return e
			}
			return err
		}}
		p, err := lc.ListenPacket(context.Background(), "udp4", "0.0.0.0:5353")
		if err != nil {
			log.Print("mdns: ", err)
			time.Sleep(time.Minute)
			continue
		}
		udp := p.(*net.UDPConn)
		raw, err := udp.SyscallConn()
		if err == nil {
			_ = raw.Control(func(fd uintptr) {
				m := &syscall.IPMreq{Multiaddr: group.As4(), Interface: at.As4()}
				err = syscall.SetsockoptIPMreq(int(fd), syscall.IPPROTO_IP, syscall.IP_ADD_MEMBERSHIP, m)
			})
		}
		if err != nil {
			log.Print("mdns: ", err)
			_ = udp.Close()
			time.Sleep(20 * time.Second)
			continue
		}
		answer(udp, host, addr, *at)
		_ = udp.Close()
	}
}

// answer goes on until the box's address is another one.
func answer(udp *net.UDPConn, host string, addr *atomic.Pointer[netip.Addr], at netip.Addr) {
	b := make([]byte, 9000)
	for {
		if now := addr.Load(); now == nil || *now != at {
			return
		}
		_ = udp.SetReadDeadline(time.Now().Add(5 * time.Second))
		n, from, err := udp.ReadFromUDPAddrPort(b)
		if err != nil {
			if e, ok := err.(net.Error); ok && e.Timeout() {
				continue
			}
			return
		}
		if out, alone := reply(b[:n], host, at, from.Port() != 5353); out != nil && home(from.Addr()) {
			to := netip.AddrPortFrom(netip.MustParseAddr("224.0.0.251"), 5353)
			if alone {
				to = from
			}
			_, _ = udp.WriteToUDPAddrPort(out, to)
		}
	}
}

// reply is nil for a question about anybody else. alone: it goes to the one who asked, not to all.
func reply(b []byte, host string, at netip.Addr, plain bool) (out []byte, alone bool) {
	var p dnsmessage.Parser
	h, err := p.Start(b)
	if err != nil || h.Response {
		return nil, false
	}
	for {
		q, err := p.Question()
		if err != nil {
			return nil, false
		}
		if !strings.EqualFold(q.Name.String(), host+".") || (q.Type != dnsmessage.TypeA && q.Type != dnsmessage.TypeALL) {
			continue
		}
		m := dnsmessage.Message{
			Header: dnsmessage.Header{Response: true, Authoritative: true},
			Answers: []dnsmessage.Resource{{
				Header: dnsmessage.ResourceHeader{Name: q.Name, Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET | 1<<15, TTL: 60},
				Body:   &dnsmessage.AResource{A: at.As4()},
			}},
		}
		if plain { // an ordinary resolver asked: it wants its own question back
			m.ID, m.Questions, m.Answers[0].Header.Class = h.ID, []dnsmessage.Question{q}, dnsmessage.ClassINET
		}
		out, err := m.Pack()
		if err != nil {
			return nil, false
		}
		return out, plain || q.Class&(1<<15) != 0
	}
}
