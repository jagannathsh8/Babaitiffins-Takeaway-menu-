package main

// Console 4.22: a slip no printer took waits ("waiting") instead of being given up. Every 30 s the
// Console tries the waiting slips again, oldest first, on their printers (and backups), so they
// print as soon as a printer answers (also after an IP change: the printer is followed). A slip
// waits at most an hour, then it is cleared, so a printer switched on next morning doesn't print
// yesterday's orders. Staff can clear one or all, or send them all to another printer.

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	waitEvery    = 30 * time.Second
	waitMaxAge   = 60 * time.Minute
	waitClearMsg = "Cleared · not printed"
)

var waitMu sync.Mutex // one round at a time (the loop, Print on another printer)

func directWaitLoop() {
	for {
		time.Sleep(waitEvery)
		retryWaiting("")
	}
}

// waitingJobs: the Console's slips waiting for a printer, oldest first.
func waitingJobs() []*Job {
	prMu.Lock()
	defer prMu.Unlock()
	var out []*Job
	for _, j := range prJobs {
		if j.Source == "console" && j.Status == "waiting" {
			out = append(out, j)
		}
	}
	sort.SliceStable(out, func(a, b int) bool { return out[a].Recv < out[b].Recv })
	return out
}

// kotForJob: the order from Petpooja's list, else as the job remembers it.
func kotForJob(j *Job) Kot {
	prMu.Lock()
	k := Kot{ID: j.Kot, Token: j.KotNo, OrderType: j.OrderType, Items: j.Items, Created: j.Recv, Online: j.OrderType == 1}
	if j.Metadata != nil {
		k.POID = j.Metadata.OrderID
	}
	prMu.Unlock()
	ppMu.Lock()
	for _, x := range ppKots {
		if x.ID == j.Kot {
			k = x
		}
	}
	ppMu.Unlock()
	return k
}

// retryWaiting: one round. to != "": send every waiting slip to that printer now.
func retryWaiting(to string) (printed, left int) {
	waitMu.Lock()
	defer waitMu.Unlock()
	now := time.Now()
	for _, j := range waitingJobs() {
		prMu.Lock()
		since, name := j.WaitSince, jobName(j)
		prMu.Unlock()
		if to == "" && since > 0 && now.Sub(time.UnixMilli(since)) > waitMaxAge {
			clearWaiting(j, fmt.Sprintf("%s (waited %d min for a printer)", waitClearMsg, int(waitMaxAge.Minutes())))
			addAlert("bad", "", fmt.Sprintf("%s waited %d min for a printer and was cleared (not printed). ↻ prints it if still needed.", name, int(waitMaxAge.Minutes())), 0)
			continue
		}
		if retryJob(j, to) {
			printed++
			mins := int(now.Sub(time.UnixMilli(since)).Minutes())
			log.Printf("print: %s printed after waiting %d min", name, mins)
			addAlert("good", "", fmt.Sprintf("%s printed (it waited %d min for a printer).", name, mins), 0)
		} else {
			left++
		}
	}
	return
}

// retryJob: the slips of j that didn't print, again. True when all have printed now.
func retryJob(j *Job, to string) bool {
	if _, busy := busyJobs.LoadOrStore(j.ID, true); busy {
		return false
	}
	defer busyJobs.Delete(j.ID)
	k := kotForJob(j)
	plan := directPlan(directConfig(), k)
	prMu.Lock()
	outs := append([]PrintOut(nil), j.Outs...)
	tok, otp, otpName, recv := j.Token, j.OTP, j.OTPName, time.UnixMilli(j.Recv)
	prMu.Unlock()
	tags := petpoojaSlipTags(j, k)
	all := true
	for i := range outs {
		if outs[i].OK {
			continue
		}
		var s *directSlip
		for p := range plan {
			if plan[p].name == outs[i].Rule {
				s = &plan[p]
			}
		}
		if s == nil { // its printer was taken off since: the order's bill slip
			for p := range plan {
				if plan[p].bill {
					s = &plan[p]
					break
				}
			}
		}
		if s == nil && to == "" {
			all = false
			continue
		}
		if s == nil {
			s = &directSlip{bill: true, name: outs[i].Rule}
		}
		printers := s.printers
		if to != "" {
			printers = []string{to}
		} else if !anyAnswers(printers) {
			all = false // still no printer: wait quietly (no alert every 30 s)
			continue
		}
		d := slipForOTP(k, tok, *s, false, otp, otpName)
		d.Tags = tags
		o := PrintOut{Rule: outs[i].Rule, Part: outs[i].Part, Copies: 1}
		sendChain(j, &o, printers, &image2bytes{d: d}, recv)
		outs[i] = o
		if !o.OK {
			all = false
		}
	}
	prMu.Lock()
	j.Outs = outs
	if all {
		j.Status, j.SentAt, j.Error = "sent", nowISO(), ""
		var dests []string
		for _, o := range outs {
			dests = append(dests, printerLabel(o.Printer))
		}
		j.Destination = strings.Join(dests, ", ")
	}
	saveJobLocked(j)
	prMu.Unlock()
	if all && j.Kot != 0 {
		go notePrinted(j.Kot, j)
	}
	return all
}

func anyAnswers(printers []string) bool {
	for _, p := range printers {
		if p != "" && printerProblem(p) == "" {
			return true
		}
	}
	return false
}

func clearWaiting(j *Job, why string) {
	prMu.Lock()
	defer prMu.Unlock()
	if j.Status != "waiting" {
		return
	}
	j.Status, j.Destination = "cleared", why
	saveJobLocked(j)
	log.Printf("print: %s %s", jobName(j), why)
}

// clearWaitingAll (Clear all on the Prints page): id "" clears every waiting slip.
func clearWaitingByHand(id string) int {
	n := 0
	for _, j := range waitingJobs() {
		if id == "" || j.ID == id {
			clearWaiting(j, waitClearMsg+" (cleared by hand)")
			n++
		}
	}
	return n
}

// handleWaiting: GET the waiting slips; POST {action: "clear", job} (job "" = all) or
// {action: "printto", printer} (all waiting slips to that printer now).
func handleWaiting(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		type row struct {
			ID, Name, Printer, Error string
			Since, Recv              int64
			Kot                      int64
		}
		var out []row
		for _, j := range waitingJobs() {
			prMu.Lock()
			p := ""
			for _, o := range j.Outs {
				if !o.OK {
					p = printerLabel(o.Printer)
					break
				}
			}
			out = append(out, row{ID: j.ID, Name: jobName(j), Printer: p, Error: j.Error, Since: j.WaitSince, Recv: j.Recv, Kot: j.KotNo})
			prMu.Unlock()
		}
		writeJSON(w, map[string]any{"ok": true, "waiting": out, "maxMin": int(waitMaxAge.Minutes())})
		return
	}
	if r.Method != http.MethodPost || !fromOwnPage(r) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	var in struct {
		Action  string `json:"action"`
		Job     string `json:"job"`
		Printer string `json:"printer"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&in)
	switch in.Action {
	case "clear":
		n := clearWaitingByHand(in.Job)
		reply(w, n > 0, fmt.Sprintf("Cleared %d slip%s: they won't print.", n, map[bool]string{true: "", false: "s"}[n == 1]))
	case "printto":
		if strings.TrimSpace(in.Printer) == "" {
			reply(w, false, "Choose a printer.")
			return
		}
		printed, left := retryWaiting(in.Printer)
		if left > 0 {
			reply(w, printed > 0, fmt.Sprintf("Printed %d on %s; %d still waiting (that printer didn't take them either).", printed, printerLabel(in.Printer), left))
			return
		}
		reply(w, true, fmt.Sprintf("Printed %d on %s.", printed, printerLabel(in.Printer)))
	default:
		reply(w, false, "Unknown action.")
	}
}
