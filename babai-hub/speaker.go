package main

// 4.26: dosa calls on this PC's speaker. The Console already knows when a dine-in dosa token turns
// ready (the token board); with "Speaker calls" on it says "Token 2 4 0 1, dosa ready. Kindly
// collect." on the speaker plugged into this PC, and again (reminders) at 1, 2, 4 and 5 minutes
// while the token is still ready. Dine-in dosa tokens only: that is all the board holds.
// The worker plans the calls; the tray agent (the user's session, which owns the sound card)
// fetches them from /window/speak and speaks them with the Windows voice.

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

var speakRemind = []int{1, 2, 4, 5} // minutes after ready

type spkState struct {
	at   int64 // ready since (ms)
	done int   // reminders already called (bit per speakRemind index)
}

type speakPlanner struct {
	seen   map[string]*spkState
	seeded bool
}

type readyTok struct {
	label string
	at    int64
}

// plan: the calls due now for the ready tokens. The first tick after switching on only remembers
// the tokens already ready (no call for them), so switching on never announces the backlog.
func (p *speakPlanner) plan(ready []readyTok, now int64, on bool) (fresh, remind []string) {
	if !on {
		p.seen, p.seeded = nil, false
		return
	}
	if p.seen == nil {
		p.seen = map[string]*spkState{}
	}
	cur := map[string]bool{}
	for _, t := range ready {
		cur[t.label] = true
		s := p.seen[t.label]
		at := t.at
		if at <= 0 {
			at = now
		}
		if s == nil {
			s = &spkState{at: at}
			p.seen[t.label] = s
			if p.seeded {
				fresh = append(fresh, t.label)
			} else {
				for i, m := range speakRemind { // the backlog: no calls, no catch-up reminders
					if now-at >= int64(m)*60_000 {
						s.done |= 1 << i
					}
				}
			}
			continue
		}
		due := -1
		for i, m := range speakRemind {
			if s.done&(1<<i) == 0 && now-s.at >= int64(m)*60_000 {
				due = i
				s.done |= 1 << i
			}
		}
		if due >= 0 {
			remind = append(remind, t.label)
		}
	}
	for l := range p.seen {
		if !cur[l] {
			delete(p.seen, l)
		}
	}
	p.seeded = true
	return
}

// spokenLabel: how a token is said: digit by digit ("2 4 0 1"), a table as "table 4".
func spokenLabel(l string) string {
	l = strings.TrimSpace(l)
	if len(l) > 1 && (l[0] == 'T' || l[0] == 't') && strings.Trim(l[1:], "0123456789") == "" {
		return "table " + spacedDigits(l[1:])
	}
	return spacedDigits(strings.NewReplacer("#", "", "-", " ").Replace(l))
}

func spacedDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r == ' ' {
			continue
		}
		if b.Len() > 0 {
			b.WriteByte(' ')
		}
		b.WriteRune(r)
	}
	return b.String()
}

func joinTokens(ls []string) string {
	var p []string
	for _, l := range ls {
		p = append(p, spokenLabel(l))
	}
	if len(p) == 1 {
		return p[0]
	}
	return strings.Join(p[:len(p)-1], ", ") + " and " + p[len(p)-1]
}

func freshCall(ls []string) string  { return "Token " + joinTokens(ls) + ", dosa ready. Kindly collect." }
func remindCall(ls []string) string { return "Reminder. Token " + joinTokens(ls) + ", your dosa is waiting at the counter." }

func chunk3(ls []string) [][]string {
	var out [][]string
	for len(ls) > 0 {
		n := min(3, len(ls))
		out = append(out, ls[:n])
		ls = ls[n:]
	}
	return out
}

var (
	spkMu    sync.Mutex
	spkQueue []string
	spkPlan  speakPlanner
)

func speakEnqueue(texts ...string) {
	spkMu.Lock()
	defer spkMu.Unlock()
	for _, t := range texts {
		if len(spkQueue) >= 20 {
			spkQueue = spkQueue[1:]
		}
		spkQueue = append(spkQueue, t)
	}
}

func speakerTick(now int64) {
	on := getConfig().Speaker
	var ready []readyTok
	if on {
		mu.Lock()
		for _, t := range board.ready {
			ready = append(ready, readyTok{t.Label, t.ReadyAt})
		}
		mu.Unlock()
	}
	spkMu.Lock()
	fresh, remind := spkPlan.plan(ready, now, on)
	spkMu.Unlock()
	for _, c := range chunk3(fresh) {
		speakEnqueue(freshCall(c))
	}
	for _, c := range chunk3(remind) {
		speakEnqueue(remindCall(c))
	}
}

func speakerLoop() {
	for {
		time.Sleep(time.Second)
		func() {
			defer func() { _ = recover() }()
			speakerTick(time.Now().UnixMilli())
		}()
	}
}

// /window/speak: the tray agent takes the calls waiting to be said.
func handleWindowSpeak(w http.ResponseWriter, r *http.Request) {
	spkMu.Lock()
	q := spkQueue
	spkQueue = nil
	spkMu.Unlock()
	writeJSON(w, map[string]any{"say": q, "voice": voiceText(getConfig().Voice)})
}

func handleSpeakerAPI(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		writeJSON(w, map[string]any{"on": getConfig().Speaker})
		return
	}
	if !fromOwnPage(r) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	var in struct {
		On   *bool `json:"on"`
		Test bool  `json:"test"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&in); err != nil {
		reply(w, false, "Couldn't read.")
		return
	}
	if in.Test {
		speakEnqueue(freshCall([]string{"K 25"}))
		reply(w, true, "Test call sent to the speaker.")
		return
	}
	if in.On == nil {
		reply(w, false, "Couldn't read.")
		return
	}
	c := getConfig()
	c.Speaker = *in.On
	if err := saveConfig(c); err != nil {
		reply(w, false, "Couldn't save: "+err.Error())
		return
	}
	reply(w, true, map[bool]string{true: "Speaker calls on: dine-in dosa tokens are called on this PC's speaker.", false: "Speaker calls off."}[*in.On])
}
