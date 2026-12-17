//go:build windows

package main

// Global low-level keyboard hook for HID barcode scanners: catches rapid keystrokes from the
// scanner regardless of which window is in front. The scanner types digits + Enter much faster
// than a person (~10-30 ms per key vs 100+ ms), so the hook collects keys that arrive faster
// than 60 ms apart and treats the result as a scan when it ends with Enter.

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

var (
	ksUser32    = syscall.NewLazyDLL("user32.dll")
	ksKernel32  = syscall.NewLazyDLL("kernel32.dll")
	pSetHookEx  = ksUser32.NewProc("SetWindowsHookExW")
	pUnhookHook = ksUser32.NewProc("UnhookWindowsHookEx")
	pCallNext   = ksUser32.NewProc("CallNextHookEx")
	pGetMessage = ksUser32.NewProc("GetMessageW")
	pPostThread = ksUser32.NewProc("PostThreadMessageW")
	pGetTID     = ksKernel32.NewProc("GetCurrentThreadId")
	pGetModule  = ksKernel32.NewProc("GetModuleHandleW")
)

const (
	whKeyboardLL = 13
	wmKeyDown    = 0x0100
	wmQuit       = 0x0012
	ksGap        = 60 * time.Millisecond
	ksMin        = 4
)

type kbdllHookStruct struct {
	VkCode      uint32
	ScanCode    uint32
	Flags       uint32
	Time        uint32
	DwExtraInfo uintptr
}

var (
	keyScanMu   sync.Mutex
	keyScanOn_  bool
	keyScanWake = make(chan struct{}, 1)
	ksBuf       []byte
	ksLast      time.Time
	ksBufMu     sync.Mutex
)

func keyScanState() bool {
	keyScanMu.Lock()
	defer keyScanMu.Unlock()
	return keyScanOn_
}

func wakeKeyScan() {
	select {
	case keyScanWake <- struct{}{}:
	default:
	}
}

// keyScanLoop runs in the worker process (Session 0 on Windows services).
// It does NOT install the keyboard hook here — the hook runs in the agent
// process (--window) which has the user's desktop. This loop just tracks
// whether keyscan is configured on, so the agent can poll /window/state.
func keyScanLoop() {
	for {
		on := getConfig().KeyScan
		keyScanMu.Lock()
		keyScanOn_ = on
		keyScanMu.Unlock()
		select {
		case <-keyScanWake:
		case <-time.After(5 * time.Second):
		}
	}
}

func vkToChar(vk uint32) byte {
	switch {
	case vk >= 0x30 && vk <= 0x39:
		return byte(vk)
	case vk >= 0x41 && vk <= 0x5A:
		return byte(vk)
	case vk >= 0x60 && vk <= 0x69:
		return byte(vk - 0x60 + '0')
	case vk == 0x0D:
		return '\r'
	case vk == 0xBD || vk == 0x6D:
		return '-'
	case vk == 0xBE || vk == 0x6E:
		return '.'
	default:
		return 0
	}
}

// agentKeyScanLoop runs in the agent process (--window) which has the user's
// desktop. It polls the worker's /window/state for the keyscan config and
// installs/removes the keyboard hook accordingly.
func agentKeyScanLoop(port int) {
	var hookStop chan struct{}
	var hookRunning atomic.Bool

	c := &http.Client{Timeout: 2 * time.Second}
	for {
		wanted := false
		resp, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/window/state", port))
		if err == nil {
			var st struct {
				KeyScan bool `json:"keyscan"`
			}
			json.NewDecoder(resp.Body).Decode(&st)
			resp.Body.Close()
			wanted = st.KeyScan
		}

		if wanted && !hookRunning.Load() {
			hookStop = make(chan struct{})
			hookRunning.Store(true)
			go func(stop chan struct{}) {
				defer hookRunning.Store(false) // a failed or ended hook is retried on the next poll
				defer func() {
					if r := recover(); r != nil {
						log.Printf("keyscan agent: %v", r) // never take the tray down with it
					}
				}()
				if err := runAgentKeyHook(port, stop); err != nil {
					log.Printf("keyscan agent: %v", err)
				}
			}(hookStop)
		} else if !wanted && hookRunning.Load() && hookStop != nil {
			close(hookStop)
			hookStop = nil
		}
		time.Sleep(3 * time.Second)
	}
}

// runAgentKeyHook installs the keyboard hook in the agent process and POSTs
// detected scans to the worker.
func runAgentKeyHook(port int, stop chan struct{}) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	tid, _, _ := pGetTID.Call()
	cl := &http.Client{Timeout: 5 * time.Second}

	cb := syscall.NewCallback(func(nCode int, wParam uintptr, lParam uintptr) uintptr {
		if nCode >= 0 && wParam == wmKeyDown {
			kb := (*kbdllHookStruct)(unsafe.Pointer(lParam))
			ch := vkToChar(kb.VkCode)
			if ch != 0 {
				ksBufMu.Lock()
				now := time.Now()
				if now.Sub(ksLast) > ksGap && len(ksBuf) > 0 {
					ksBuf = ksBuf[:0]
				}
				if ch == '\r' {
					if len(ksBuf) >= ksMin {
						code := string(ksBuf)
						go func() {
							body := fmt.Sprintf(`{"c":"%s"}`, code)
							cl.Post(fmt.Sprintf("http://127.0.0.1:%d/window/scan", port),
								"application/json", strings.NewReader(body))
						}()
					}
					ksBuf = ksBuf[:0]
				} else {
					if len(ksBuf) < 200 {
						ksBuf = append(ksBuf, ch)
					}
				}
				ksLast = now
				ksBufMu.Unlock()
			}
		}
		ret, _, _ := pCallNext.Call(0, uintptr(nCode), wParam, lParam)
		return ret
	})

	hMod, _, _ := pGetModule.Call(0)
	h, _, err := pSetHookEx.Call(whKeyboardLL, cb, hMod, 0)
	if h == 0 {
		return err
	}
	log.Println("keyscan agent: global keyboard hook active")

	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-done:
			return
		case <-stop:
			pPostThread.Call(tid, wmQuit, 0, 0)
		}
	}()

	type point struct{ X, Y int32 }
	type msg struct {
		HWnd    uintptr
		Message uint32
		WParam  uintptr
		LParam  uintptr
		Time    uint32
		Pt      point
	}
	var m msg
	for {
		r, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if r == 0 || r == uintptr(^uintptr(0)) {
			break
		}
	}
	pUnhookHook.Call(h)
	log.Println("keyscan agent: global keyboard hook stopped")
	return nil
}

