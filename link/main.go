// Kashi's link: the box's end of the straight line from a phone's app.
//
// The app on the phone is a page of its own on https, always there; from https a browser lets no page
// ask a plain http address on the home network. What it does let it do is WebRTC, to anyone. So this
// is a WebRTC peer with nothing left to agree on: the phone knows the box's address and certificate
// from the QR code, and no server introduces them.
//
//	phone                                 here
//	ICE (STUN, over UDP)               →  answered as an "ice-lite" peer; the user name is the line's name
//	DTLS, SCTP, one data channel       →  pion
//	requests on it, many at a time     →  the box's own web server on 127.0.0.1, which checks each phone's key
//
// A phone in another country has its word brought by the relay (Away.kt), and then opens the same line:
// straight here through both modems, or over the relay's bridge, that passes on what it cannot read. A relay
// on a host without UDP has no such bridge: then both ask a public STUN server how they look from outside.
//
// It runs as a child of the app and ends with it. web/app/line.js is the phone's end.
package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pion/datachannel"
	"github.com/pion/dtls/v3"
	"github.com/pion/logging"
	"github.com/pion/sctp"
	"github.com/pion/stun/v4"
	"github.com/pion/transport/v5/packetio"
)

const (
	maxLines = 24               // phones, and what is left of their earlier lines
	maxFar   = 8                // those that are not at home, beside them
	maxAsks  = 32               // requests at a time on one line
	silence  = 30 * time.Second // a browser that is there says so every few seconds
	strange  = 40 * time.Second // from afar, with nothing asked yet that the box had a yes for: somebody else may need the place
	piece    = 16<<10 - 5       // with its five bytes ahead: the largest message every browser takes
)

// What a message on the line is: one byte, the request's number (four bytes), and then
const (
	head = 1 // JSON: the request, or the answer to it
	body = 2 // a piece of its body
	end  = 3 // no more of it
	stop = 4 // from the phone: never mind. From here: it failed
)

type server struct {
	udp    *net.UDPConn
	stuns  []string
	cert   tls.Certificate
	base   string
	client *http.Client
	logs   logging.LoggerFactory

	mu     sync.Mutex
	byName map[string]*line
	byPath map[path]*line
	guests map[string]*guest
	asked  map[[stun.TransactionIDSize]byte]chan netip.AddrPort
}

// path is where a phone is heard: the socket, and who writes there.
type path struct {
	c *net.UDPConn
	a netip.AddrPort
}

// guest is a phone that is not at home and was let in by the relay's word, under this line's name.
type guest struct{ until time.Time }

func main() {
	listen := flag.String("listen", ":8766", "UDP address for the phones")
	base := flag.String("http", "http://127.0.0.1:8765", "the box's web server")
	keep := flag.String("key", "", "file of this box's certificate; made when missing")
	stuns := flag.String("stun", "stun.cloudflare.com:3478,stun.l.google.com:19302", "who tells how this box looks from outside, where the relay cannot")
	alone := flag.Bool("alone", false, "go on when the standard input ends")
	flag.Parse()
	log.SetFlags(0)

	cert, err := certificate(*keep)
	if err != nil {
		log.Fatal("certificate: ", err)
	}
	addr, err := net.ResolveUDPAddr("udp", *listen)
	if err != nil {
		log.Fatal(err)
	}
	var udp *net.UDPConn
	for i := 0; ; i++ { // the one before this may still be ending
		if udp, err = net.ListenUDP("udp", addr); err == nil {
			break
		}
		if i == 20 {
			log.Fatal(err)
		}
		time.Sleep(500 * time.Millisecond)
	}
	print := sha256.Sum256(cert.Certificate[0])
	hexed := hex.EncodeToString(print[:])
	quiet := logging.NewDefaultLoggerFactory()
	quiet.DefaultLogLevel = logging.LogLevelDisabled
	s := &server{
		udp: udp, stuns: strings.Split(*stuns, ","), cert: cert, base: strings.TrimRight(*base, "/"), logs: quiet,
		// the web server ends an idle connection after 30 seconds: never send on one it is just ending
		client: &http.Client{Transport: &http.Transport{MaxIdleConnsPerHost: 8, IdleConnTimeout: 10 * time.Second}},
		byName: map[string]*line{}, byPath: map[path]*line{}, guests: map[string]*guest{}, asked: map[[stun.TransactionIDSize]byte]chan netip.AddrPort{},
	}
	var here atomic.Pointer[netip.Addr]
	fmt.Printf("{\"print\":%q}\n", hexed)
	go func() { // the app says the box's address, a line each time it is another, and who calls from afar; when it is gone, so is this
		for in := bufio.NewScanner(os.Stdin); in.Scan(); {
			if b := in.Bytes(); len(b) > 0 && b[0] == '{' {
				var q call
				if json.Unmarshal(b, &q) == nil {
					go func() {
						out, _ := json.Marshal(called{q.Line, s.call(q)})
						fmt.Printf("%s\n", out)
					}()
				}
			} else if a, err := netip.ParseAddr(strings.TrimSpace(in.Text())); err == nil && a.Is4() {
				here.Store(&a)
			}
		}
		if !*alone {
			os.Exit(0)
		}
	}()
	go name("kashi-"+hexed[:8]+".local", &here)
	log.Fatal(s.read())
}

// certificate is the box's for good: the phones know the box by it.
func certificate(file string) (tls.Certificate, error) {
	if b, err := os.ReadFile(file); err == nil {
		if c, err := tls.X509KeyPair(b, b); err == nil {
			return c, nil
		}
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return tls.Certificate{}, err
	}
	// no real dates: a box without a clock battery wakes up in the past
	t := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "kashi"},
		NotBefore: time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC), NotAfter: time.Date(2049, 1, 1, 0, 0, 0, 0, time.UTC)}
	der, err := x509.CreateCertificate(rand.Reader, t, t, &key.PublicKey, key)
	if err != nil {
		return tls.Certificate{}, err
	}
	k, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		return tls.Certificate{}, err
	}
	b := append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: k})...)
	if file != "" {
		if err := os.WriteFile(file+".new", b, 0o600); err != nil {
			return tls.Certificate{}, err
		}
		if err := os.Rename(file+".new", file); err != nil {
			return tls.Certificate{}, err
		}
	}
	return tls.X509KeyPair(b, b)
}

// home: the same addresses the box's web server answers.
func home(a netip.Addr) bool {
	a = a.Unmap()
	return a.IsPrivate() || a.IsLoopback() || a.IsLinkLocalUnicast()
}

func (s *server) read() error {
	buf := make([]byte, 4096)
	for {
		n, from, err := s.udp.ReadFromUDPAddrPort(buf)
		if err != nil {
			var gone net.Error
			if errors.As(err, &gone) && !errors.Is(err, net.ErrClosed) {
				continue // word of a phone that left, not of this socket
			}
			return err
		}
		if n > 0 {
			s.hear(buf[:n], path{s.udp, from})
		}
	}
}

func (s *server) hear(b []byte, from path) {
	switch {
	case b[0] < 2 && stun.IsMessage(b):
		s.greet(append([]byte(nil), b...), from)
	case b[0] >= 20 && b[0] <= 63: // DTLS
		s.mu.Lock()
		l := s.byPath[from]
		if l != nil {
			l.to = from // a phone with two networks asks on both; it is answered on the one it speaks on
		}
		s.mu.Unlock()
		if l != nil {
			_, _ = l.in.Write(b, nil)
		}
	}
}

// greet answers a browser's "are you there". The name it asks for is new for each line and is also
// the line's password: what guards the box is its certificate, and each phone's own key. From outside
// the home only a guest is answered.
func (s *server) greet(b []byte, from path) {
	m := &stun.Message{Raw: b}
	var user stun.Username
	if m.Decode() != nil {
		return
	}
	if m.Type == stun.BindingSuccess {
		s.told(m)
		return
	}
	if m.Type != stun.BindingRequest || user.GetFrom(m) != nil {
		return
	}
	name, _, ok := strings.Cut(user.String(), ":")
	if !ok || !goodName(name) || stun.NewShortTermIntegrity(name).Check(m) != nil {
		return
	}
	s.mu.Lock()
	g := s.guests[name]
	if g == nil && (from.c != s.udp || !home(from.a.Addr())) {
		s.mu.Unlock()
		return
	}
	l, isNew := s.byName[name], false
	if l == nil {
		if g == nil && len(s.byName)-len(s.guests) >= maxLines {
			s.mu.Unlock()
			return
		}
		l, isNew = &line{s: s, name: name, outside: g != nil, born: time.Now(), in: packetio.NewBuffer(), far: net.UDPAddrFromAddrPort(from.a), to: from}, true
		l.in.SetLimitSize(1 << 20)
		s.byName[name] = l
	}
	l.heard = time.Now()
	if isNew || m.Contains(stun.AttrUseCandidate) {
		l.to = from
	}
	s.byPath[from] = l
	s.mu.Unlock()
	if isNew {
		go l.run()
	}
	out, err := stun.Build(m, stun.BindingSuccess, &stun.XORMappedAddress{IP: from.a.Addr().Unmap().AsSlice(), Port: int(from.a.Port())}, stun.NewShortTermIntegrity(name), stun.Fingerprint)
	if err == nil {
		_, _ = from.c.WriteToUDPAddrPort(out.Raw, from.a)
	}
}

func goodName(s string) bool { return len(s) >= 24 && len(s) <= 64 && strings.HasPrefix(s, "kashi") }

// call is a phone that is not at home, as the app tells of it: the name of the line it is about to open,
// and where the relay takes datagrams, or, from one that takes none, how the phone looks from outside. called is the answer: where to knock.
type call struct {
	Line string   `json:"line"`
	Via  string   `json:"via"`
	At   []string `json:"at"`
}
type called struct {
	Line string   `json:"line"`
	At   []string `json:"at"`
}

// call lets the phone in. A modem lets in only whom its own home has written to, so both ends write first;
// where even that opens no way (many a mobile network), there is the relay's bridge.
func (s *server) call(q call) []string {
	via, err := netip.ParseAddrPort(q.Via)
	if bridge := err == nil && via.Addr().Is4(); !goodName(q.Line) || (!bridge && (q.Via != "" || len(q.At) == 0 || len(q.At) > 4)) {
		return []string{}
	}
	g := &guest{until: time.Now().Add(40 * time.Second)}
	s.mu.Lock()
	if s.guests[q.Line] != nil || !s.room() {
		s.mu.Unlock()
		return []string{}
	}
	s.guests[q.Line] = g
	s.mu.Unlock()
	at := []string{}
	if q.Via == "" {
		for _, name := range s.stuns {
			a, err := net.ResolveUDPAddr("udp4", strings.TrimSpace(name))
			if err != nil {
				continue
			}
			if me, ok := s.outside(netip.AddrPortFrom(a.AddrPort().Addr().Unmap(), a.AddrPort().Port())); ok {
				go s.hold(q.Line, g, func(int) {
					s.mu.Lock()
					here := s.byName[q.Line] != nil
					s.mu.Unlock()
					for _, phone := range q.At {
						if !here { // from then on what the two say to each other keeps the way open
							s.knock(phone)
						}
					}
				})
				return append(at, me.String())
			}
		}
		s.mu.Lock()
		delete(s.guests, q.Line)
		s.mu.Unlock()
		return at
	}
	if me, ok := s.outside(via); ok {
		at = append(at, me.String())
	}
	c, err := net.ListenUDP("udp4", nil)
	if err != nil {
		return at
	}
	go s.bridge(q.Line, g, c, via)
	return append(at, via.String())
}

// room for one more guest, under s.mu: one who never came gives his place.
func (s *server) room() bool {
	if len(s.guests) < maxFar {
		return true
	}
	oldest := ""
	for name, g := range s.guests {
		if s.byName[name] == nil && (oldest == "" || g.until.Before(s.guests[oldest].until)) {
			oldest = name
		}
	}
	delete(s.guests, oldest)
	return oldest != ""
}

// outside asks the relay, or a STUN server, how this box looks from there.
func (s *server) outside(via netip.AddrPort) (netip.AddrPort, bool) {
	m, err := stun.Build(stun.TransactionID, stun.BindingRequest)
	if err != nil {
		return netip.AddrPort{}, false
	}
	said := make(chan netip.AddrPort, 1)
	s.mu.Lock()
	s.asked[m.TransactionID] = said
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.asked, m.TransactionID)
		s.mu.Unlock()
	}()
	for i := 0; i < 4; i++ {
		_, _ = s.udp.WriteToUDPAddrPort(m.Raw, via)
		select {
		case a := <-said:
			return a, true
		case <-time.After(300 * time.Millisecond):
		}
	}
	return netip.AddrPort{}, false
}

func (s *server) told(m *stun.Message) {
	var x stun.XORMappedAddress
	if x.GetFrom(m) != nil {
		return
	}
	a, ok := netip.AddrFromSlice(x.IP)
	if !ok {
		return
	}
	s.mu.Lock()
	said := s.asked[m.TransactionID]
	delete(s.asked, m.TransactionID)
	s.mu.Unlock()
	if said != nil {
		said <- netip.AddrPortFrom(a.Unmap(), uint16(x.Port))
	}
}

// knock writes to where the phone is heard from, for this home's modem to let it in; the phone goes on
// asking, and so this does. To the internet only: nobody makes this box write to what is beside it.
func (s *server) knock(phone string) {
	if a, err := netip.ParseAddrPort(phone); err == nil && a.Addr().Is4() && a.Addr().IsGlobalUnicast() && !home(a.Addr()) {
		_, _ = s.udp.WriteToUDPAddrPort([]byte{0}, a)
	}
}

// bridge is this line's place at the relay, held for as long as the line is there.
func (s *server) bridge(name string, g *guest, c *net.UDPConn, via netip.AddrPort) {
	defer c.Close()
	var joined atomic.Bool
	go func() {
		buf := make([]byte, 4096)
		for {
			n, from, err := c.ReadFromUDPAddrPort(buf)
			if errors.Is(err, net.ErrClosed) {
				return
			}
			if err != nil || n == 0 || netip.AddrPortFrom(from.Addr().Unmap(), from.Port()) != via {
				continue
			}
			if string(buf[:n]) == "kashi-here" {
				joined.Store(true)
				continue
			}
			if phone, ok := strings.CutPrefix(string(buf[:n]), "kashi-from "); ok {
				s.knock(phone)
				continue
			}
			s.hear(buf[:n], path{c, from})
		}
	}()
	s.hold(name, g, func(i int) {
		if !joined.Load() || i%40 == 0 {
			_, _ = c.WriteToUDPAddrPort([]byte("kashi-join "+name), via)
		}
	})
}

// hold keeps this line's place for as long as the line is there, and sees to its way four times a second.
func (s *server) hold(name string, g *guest, way func(i int)) {
	for i := 0; ; i++ {
		s.mu.Lock()
		mine := s.guests[name] == g
		over := !mine || (s.byName[name] == nil && time.Now().After(g.until))
		if over && mine {
			delete(s.guests, name)
		}
		s.mu.Unlock()
		if over {
			return
		}
		way(i)
		time.Sleep(250 * time.Millisecond)
	}
}

// line is one phone's: to DTLS, a socket with nothing on it but that phone.
type line struct {
	s    *server
	name string
	in   *packetio.Buffer
	far  net.Addr // to DTLS it stays where it began; Wi-Fi may move it
	// not of this home: the box's web server is told so with each request
	outside bool
	born    time.Time
	// under s.mu
	to    path
	heard time.Time
	known bool // the box has said yes to it: it is one of the family's
}

func (l *line) ReadFrom(b []byte) (int, net.Addr, error) {
	n, _, err := l.in.Read(b, nil)
	return n, l.far, err
}
func (l *line) WriteTo(b []byte, _ net.Addr) (int, error) {
	l.s.mu.Lock()
	to := l.to
	l.s.mu.Unlock()
	return to.c.WriteToUDPAddrPort(b, to.a)
}
func (l *line) Close() error                       { return l.in.Close() }
func (l *line) LocalAddr() net.Addr                { return l.s.udp.LocalAddr() }
func (l *line) SetDeadline(t time.Time) error      { return l.in.SetReadDeadline(t) }
func (l *line) SetReadDeadline(t time.Time) error  { return l.in.SetReadDeadline(t) }
func (l *line) SetWriteDeadline(_ time.Time) error { return nil }

// gone: nobody is there any more, or somebody from afar who has shown nothing in all this time. Under s.mu.
func (l *line) gone(now time.Time) bool {
	return now.Sub(l.heard) > silence || (l.outside && !l.known && now.Sub(l.born) > strange)
}

func (l *line) run() {
	ctx, cancel := context.WithCancel(context.Background())
	defer func() {
		cancel()
		_ = l.Close()
		l.s.mu.Lock()
		delete(l.s.byName, l.name)
		for a, x := range l.s.byPath {
			if x == l {
				delete(l.s.byPath, a)
			}
		}
		delete(l.s.guests, l.name) // under this name it comes in no more
		l.s.mu.Unlock()
	}()
	go func() {
		t := time.NewTicker(5 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				l.s.mu.Lock()
				gone := l.gone(time.Now())
				l.s.mu.Unlock()
				if gone {
					_ = l.Close()
					return
				}
			}
		}
	}()

	d, err := dtls.Server(l, l.far, &dtls.Config{
		Certificates: []tls.Certificate{l.s.cert}, ClientAuth: dtls.RequireAnyClientCert, InsecureSkipVerify: true,
		ExtendedMasterSecret: dtls.RequireExtendedMasterSecret, LoggerFactory: l.s.logs,
		// a browser may offer these though it sends no video here; with none in common the greeting fails
		SRTPProtectionProfiles: []dtls.SRTPProtectionProfile{dtls.SRTP_AEAD_AES_128_GCM, dtls.SRTP_AES128_CM_HMAC_SHA1_80},
	})
	if err != nil {
		log.Print("dtls: ", err)
		return
	}
	defer d.Close()
	hello, done := context.WithTimeout(ctx, 20*time.Second)
	err = d.HandshakeContext(hello)
	done()
	if err != nil {
		log.Print("dtls: ", err)
		return
	}
	a, err := sctp.Client(sctp.Config{NetConn: d, LoggerFactory: l.s.logs, BlockWrite: true, MaxMessageSize: 1 << 16, MaxReceiveBufferSize: 1 << 20})
	if err != nil {
		log.Print("sctp: ", err)
		return
	}
	defer a.Close()
	c, err := datachannel.Accept(a, &datachannel.Config{LoggerFactory: l.s.logs})
	if err != nil {
		return
	}
	(&channel{s: l.s, c: c, l: l, outside: l.outside, asks: map[uint32]*ask{}}).serve(ctx)
}

// channel is the requests on one line.
type channel struct {
	s       *server
	c       *datachannel.DataChannel
	l       *line
	outside bool
	write   sync.Mutex
	mu      sync.Mutex
	asks    map[uint32]*ask
}

type ask struct {
	body   *io.PipeWriter
	cancel context.CancelFunc
}

// request is what a phone's fetch would have had.
type request struct {
	Method string `json:"m"`
	Path   string `json:"p"`
	Token  string `json:"t"`
	Type   string `json:"c"`
	Length int64  `json:"n"`
}

type answer struct {
	Status int    `json:"s"`
	Type   string `json:"c"`
	Length int64  `json:"n"`
}

func (c *channel) send(kind byte, id uint32, b []byte) error {
	m := make([]byte, 5+len(b))
	m[0] = kind
	binary.BigEndian.PutUint32(m[1:], id)
	copy(m[5:], b)
	c.write.Lock()
	defer c.write.Unlock()
	_, err := c.c.WriteDataChannel(m, false)
	return err
}

func (c *channel) serve(ctx context.Context) {
	defer func() {
		c.mu.Lock()
		defer c.mu.Unlock()
		for _, a := range c.asks {
			a.cancel()
			_ = a.body.CloseWithError(io.ErrUnexpectedEOF)
		}
	}()
	buf := make([]byte, 1<<16)
	for {
		n, _, err := c.c.ReadDataChannel(buf)
		if err != nil {
			return
		}
		if n < 5 {
			continue
		}
		id, rest := binary.BigEndian.Uint32(buf[1:5]), buf[5:n]
		c.mu.Lock()
		a, busy := c.asks[id], len(c.asks) >= maxAsks
		c.mu.Unlock()
		switch buf[0] {
		case head:
			var r request
			if a != nil || busy || json.NewDecoder(bytes.NewReader(rest)).Decode(&r) != nil || !strings.HasPrefix(r.Path, "/api/") {
				_ = c.send(stop, id, nil)
				continue
			}
			out, in := io.Pipe()
			mine, cancel := context.WithCancel(ctx)
			c.mu.Lock()
			c.asks[id] = &ask{body: in, cancel: cancel}
			c.mu.Unlock()
			go func() {
				if c.do(mine, id, r, out) != nil {
					_ = c.send(stop, id, nil)
				}
				cancel()
				_ = out.CloseWithError(io.ErrClosedPipe) // what still comes of its body goes nowhere
				c.mu.Lock()
				delete(c.asks, id)
				c.mu.Unlock()
			}()
		case body:
			if a != nil {
				_, _ = a.body.Write(rest)
			}
		case end:
			if a != nil {
				_ = a.body.Close()
			}
		case stop:
			if a != nil {
				a.cancel()
			}
		}
	}
}

func (c *channel) do(ctx context.Context, id uint32, r request, in io.Reader) error {
	if r.Length <= 0 {
		in = http.NoBody
	}
	q, err := http.NewRequestWithContext(ctx, r.Method, c.s.base+r.Path, in)
	if err != nil {
		return err
	}
	if r.Length > 0 {
		q.ContentLength = r.Length
	}
	q.Header.Set("Authorization", "Bearer "+r.Token)
	if r.Type != "" {
		q.Header.Set("Content-Type", r.Type)
	}
	if c.outside {
		q.Header.Set("X-Far", "1")
	}
	w, err := c.s.client.Do(q)
	if err != nil {
		return err
	}
	defer w.Body.Close()
	if w.StatusCode/100 == 2 {
		c.s.mu.Lock()
		c.l.known = true
		c.s.mu.Unlock()
	}
	h, _ := json.Marshal(answer{w.StatusCode, w.Header.Get("Content-Type"), w.ContentLength})
	if err := c.send(head, id, h); err != nil {
		return err
	}
	b := make([]byte, piece)
	for {
		n, err := io.ReadFull(w.Body, b)
		if n > 0 {
			if err := c.send(body, id, b[:n]); err != nil {
				return err
			}
		}
		if err == io.EOF || err == io.ErrUnexpectedEOF {
			return c.send(end, id, nil)
		}
		if err != nil {
			return err
		}
	}
}
