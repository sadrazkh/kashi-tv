package main

import (
	"net"
	"net/netip"
	"testing"
	"time"

	"github.com/pion/stun/v4"
)

// A relay without a bridge says only how the phone looks from outside: the box learns the same of itself, and writes there first.
func TestAWayWithoutABridge(t *testing.T) {
	listen := func() *net.UDPConn {
		c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = c.Close() })
		return c
	}
	box, far := listen(), listen()
	s := &server{udp: box, stuns: []string{"nobody.invalid:1", far.LocalAddr().String()}, byName: map[string]*line{}, byPath: map[path]*line{}, guests: map[string]*guest{}, asked: map[[stun.TransactionIDSize]byte]chan netip.AddrPort{}}
	go func() { _ = s.read() }()
	go func() { // a STUN server
		b := make([]byte, 1500)
		for {
			n, from, err := far.ReadFromUDP(b)
			if err != nil {
				return
			}
			m := &stun.Message{Raw: append([]byte(nil), b[:n]...)}
			if m.Decode() == nil {
				out, _ := stun.Build(m, stun.BindingSuccess, &stun.XORMappedAddress{IP: from.IP, Port: from.Port})
				_, _ = far.WriteToUDP(out.Raw, from)
			}
		}
	}()
	name := "kashi012345678901234567890123456"
	if at := s.call(call{Line: name, At: []string{"203.0.113.7:5000"}}); len(at) != 1 || at[0] != box.LocalAddr().String() {
		t.Fatalf("told the phone %v, not %v", at, box.LocalAddr())
	}
	s.mu.Lock()
	g := s.guests[name]
	s.mu.Unlock()
	if g == nil {
		t.Error("the phone is not let in")
	}
	if at := s.call(call{Line: name + "x"}); len(at) != 0 {
		t.Errorf("nobody to write to, and yet %v", at)
	}
	s.stuns = []string{"nobody.invalid:1"}
	if at := s.call(call{Line: name + "y", At: []string{"203.0.113.7:5000"}}); len(at) != 0 || s.guests[name+"y"] != nil {
		t.Errorf("no word of how it looks from outside, and yet %v", at)
	}
}

func TestALineOfAStrangerIsShort(t *testing.T) {
	now := time.Now()
	for _, c := range []struct {
		what           string
		outside, known bool
		born, heard    time.Duration
		gone           bool
	}{
		{"a phone at home, not paired yet", false, false, time.Hour, time.Second, false},
		{"one that went away", false, true, time.Hour, silence + time.Second, true},
		{"from afar, just come", true, false, strange - time.Second, time.Second, false},
		{"from afar, and never a yes", true, false, strange + time.Second, time.Second, true},
		{"from afar, one of the family's", true, true, time.Hour, time.Second, false},
	} {
		l := line{outside: c.outside, known: c.known, born: now.Add(-c.born), heard: now.Add(-c.heard)}
		if l.gone(now) != c.gone {
			t.Errorf("%s: gone is %v", c.what, !c.gone)
		}
	}
}
