package main

import (
	"testing"
	"time"
)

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
