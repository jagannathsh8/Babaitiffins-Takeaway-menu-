package main

import "testing"

func TestSpeakPlan(t *testing.T) {
	var p speakPlanner
	min := int64(60_000)
	now := int64(1_000_000_000)
	// switching on with a backlog: nothing is called
	f, r := p.plan([]readyTok{{"2401", now - 3*min}}, now, true)
	if len(f) != 0 || len(r) != 0 {
		t.Fatalf("backlog called: %v %v", f, r)
	}
	// a new token turns ready: called once
	f, r = p.plan([]readyTok{{"2401", now - 3*min}, {"2402", now}}, now+1000, true)
	if len(f) != 1 || f[0] != "2402" || len(r) != 0 {
		t.Fatalf("fresh: %v %v", f, r)
	}
	f, _ = p.plan([]readyTok{{"2401", now - 3*min}, {"2402", now}}, now+2000, true)
	if len(f) != 0 {
		t.Fatalf("called twice: %v", f)
	}
	// reminders at 1 and 2 min after ready, once each
	_, r = p.plan([]readyTok{{"2402", now}}, now+1*min+1, true)
	if len(r) != 1 {
		t.Fatalf("1 min reminder: %v", r)
	}
	_, r = p.plan([]readyTok{{"2402", now}}, now+1*min+5000, true)
	if len(r) != 0 {
		t.Fatalf("1 min reminder twice: %v", r)
	}
	_, r = p.plan([]readyTok{{"2402", now}}, now+2*min+1, true)
	if len(r) != 1 {
		t.Fatalf("2 min reminder: %v", r)
	}
	// dispatched (gone): forgotten; off: forgets everything
	p.plan(nil, now+3*min, true)
	if len(p.seen) != 0 {
		t.Fatalf("not forgotten")
	}
	p.plan([]readyTok{{"9", now}}, now, false)
	if p.seeded || p.seen != nil {
		t.Fatalf("off keeps state")
	}
}

func TestSpokenCalls(t *testing.T) {
	if got := freshCall([]string{"2401"}); got != "Token 2 4 0 1, dosa ready. Kindly collect." {
		t.Fatal(got)
	}
	if got := freshCall([]string{"K 25", "T4", "#37"}); got != "Token K 2 5, table 4 and 3 7, dosa ready. Kindly collect." {
		t.Fatal(got)
	}
	if got := remindCall([]string{"12"}); got != "Reminder. Token 1 2, your dosa is waiting at the counter." {
		t.Fatal(got)
	}
}
