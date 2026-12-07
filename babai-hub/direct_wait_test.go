package main

import (
	"io"
	"net"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func freePort(t *testing.T) string {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	a := l.Addr().String()
	l.Close()
	return a
}

// fakePrinter takes slips on addr and counts them.
func fakePrinter(t *testing.T, addr string, n *atomic.Int32) func() {
	l, err := net.Listen("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			b, _ := io.ReadAll(c)
			if len(b) > 0 {
				n.Add(1)
			}
			c.Close()
		}
	}()
	return func() { l.Close() }
}

func jobForKot(kot int64) *Job {
	prMu.Lock()
	defer prMu.Unlock()
	for _, j := range prJobs {
		if j.Kot == kot && j.Source == "console" {
			return j
		}
	}
	return nil
}

func status(j *Job) string {
	prMu.Lock()
	defer prMu.Unlock()
	return j.Status
}

// 4.22: no printer answers: the slip waits, prints when the printer is back, and is cleared after
// an hour or by hand; ↻ prints an order that never printed; Petpooja's slip never wipes the order's
// Console slip.
func keepDirect(t *testing.T) {
	dirMu.Lock()
	c, l := dirCfg, dirLoaded
	dirMu.Unlock()
	t.Cleanup(func() {
		dirMu.Lock()
		dirCfg, dirLoaded = c, l
		dirPrinted, dirBusy = map[int64]string{}, map[int64]bool{}
		dirMu.Unlock()
		ppMu.Lock()
		ppKots = nil
		ppMu.Unlock()
		prMu.Lock()
		prJobs = nil
		prMu.Unlock()
	})
}

func TestWaitingForPrinter(t *testing.T) {
	keepDirect(t)
	dataDir = t.TempDir()
	_ = os.MkdirAll(filepath.Join(dataDir, "print"), 0o755)
	prMu.Lock()
	prJobs, prCounter = nil, counterState{}
	prMu.Unlock()
	addr := freePort(t)
	c := cleanDirect(DirectCfg{Mode: "console", TypesV2: true, Types: []string{"D"}, Mains: []MainPrinter{{Printer: "lan:@" + addr}}})
	dirMu.Lock()
	dirCfg, dirLoaded = c, true
	dirMu.Unlock()
	k := Kot{ID: 990001, Token: 560, OrderType: 1, Online: true, Platform: "Swiggy", POID: "253419872416212",
		Items: []KItem{{N: "Masala Dosa", C: "Dosa", Q: 1}}}
	directPrint(c, k, time.Now())
	j := jobForKot(k.ID)
	if j == nil || status(j) != "waiting" || j.WaitSince == 0 {
		t.Fatalf("printer down: want waiting, got %+v", j)
	}
	if n := jobName(j); n != "Swiggy 6212" {
		t.Fatalf("job name %q", n)
	}
	if p, left := retryWaiting(""); p != 0 || left != 1 || status(j) != "waiting" {
		t.Fatalf("still down: printed %d left %d status %s", p, left, status(j))
	}
	var got atomic.Int32
	stop := fakePrinter(t, addr, &got)
	defer stop()
	if p, left := retryWaiting(""); p != 1 || left != 0 || status(j) != "sent" {
		t.Fatalf("printer back: printed %d left %d status %s", p, left, status(j))
	}
	time.Sleep(200 * time.Millisecond)
	if got.Load() != 1 {
		t.Fatalf("printer got %d slips", got.Load())
	}

	// an hour waiting: cleared, not printed
	stop()
	k2 := k
	k2.ID, k2.POID = 990002, "8881595621"
	directPrint(c, k2, time.Now())
	j2 := jobForKot(k2.ID)
	prMu.Lock()
	j2.WaitSince = time.Now().Add(-61 * time.Minute).UnixMilli()
	prMu.Unlock()
	retryWaiting("")
	if status(j2) != "cleared" {
		t.Fatalf("after an hour: %s", status(j2))
	}
	// by hand
	k3 := k
	k3.ID, k3.POID = 990003, "8881595622"
	directPrint(c, k3, time.Now())
	if n := clearWaitingByHand(""); n != 1 || status(jobForKot(k3.ID)) != "cleared" {
		t.Fatalf("clear all: %d", n)
	}

	// ↻ on an order with no Console slip: printed from Petpooja's KOT list
	var got2 atomic.Int32
	stop2 := fakePrinter(t, addr, &got2)
	defer stop2()
	k4 := k
	k4.ID, k4.POID = 990004, "8881595623"
	ppMu.Lock()
	ppKots = []Kot{k4}
	ppMu.Unlock()
	if ok, msg := reprintOrder("", k4.ID); !ok {
		t.Fatalf("print never-printed order: %s", msg)
	}
	for i := 0; i < 100 && (jobForKot(k4.ID) == nil || status(jobForKot(k4.ID)) != "sent"); i++ {
		time.Sleep(100 * time.Millisecond)
	}
	if j4 := jobForKot(k4.ID); j4 == nil || status(j4) != "sent" {
		t.Fatal("never-printed order not printed by ↻")
	}

	// Petpooja's slip arriving with the Console's: the order keeps the Console's slip
	cj := jobForKot(k4.ID)
	orderPrinted(&k4, &Job{ID: "pp-x", Kot: k4.ID, Token: 0})
	ordMu.Lock()
	o := orders[k4.ID]
	ordMu.Unlock()
	if o == nil || o.JobID != cj.ID || o.Token != cj.Token {
		t.Fatalf("order lost its Console slip: %+v", o)
	}
	ppMu.Lock()
	ppKots = nil
	ppMu.Unlock()
	prMu.Lock()
	prJobs = nil
	prMu.Unlock()
}

// 4.22: a KOT punched a minute ago that was already open when the Console started (so never "new")
// still prints; one punched an hour ago doesn't.
func TestRecentKotWithoutSlipPrints(t *testing.T) {
	keepDirect(t)
	dataDir = t.TempDir()
	_ = os.MkdirAll(filepath.Join(dataDir, "print"), 0o755)
	prMu.Lock()
	prJobs, prCounter = nil, counterState{}
	prMu.Unlock()
	addr := freePort(t)
	var got atomic.Int32
	stop := fakePrinter(t, addr, &got)
	defer stop()
	c := cleanDirect(DirectCfg{Mode: "console", TypesV2: true, Types: []string{"D"}, Mains: []MainPrinter{{Printer: "lan:@" + addr}}})
	dirMu.Lock()
	dirCfg, dirLoaded = c, true
	dirPrinted, dirBusy = map[int64]string{}, map[int64]bool{}
	dirMu.Unlock()
	now := time.Now()
	recent := Kot{ID: 991001, Token: 601, OrderType: 1, Online: true, Platform: "Zomato", POID: "8800000001", Created: now.Add(-time.Minute).UnixMilli(), Status: "1",
		Items: []KItem{{N: "Idli", C: "Idli", Q: 1}}}
	old := recent
	old.ID, old.POID, old.Created = 991002, "8800000002", now.Add(-time.Hour).UnixMilli()
	mkMu.Lock()
	mkFirst[recent.ID], mkFirst[old.ID] = now.Add(-time.Hour), now.Add(-time.Hour) // open when the Console started
	mkMu.Unlock()
	directOnKots([]Kot{recent, old}, now)
	for i := 0; i < 100 && (jobForKot(recent.ID) == nil || status(jobForKot(recent.ID)) != "sent"); i++ {
		time.Sleep(100 * time.Millisecond)
	}
	if j := jobForKot(recent.ID); j == nil || status(j) != "sent" {
		t.Fatal("recent KOT without a slip was not printed")
	}
	if jobForKot(old.ID) != nil {
		t.Fatal("an hour-old KOT was printed")
	}
	prMu.Lock()
	prJobs = nil
	prMu.Unlock()
}
