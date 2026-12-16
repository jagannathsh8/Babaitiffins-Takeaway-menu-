//go:build windows

package main

// Global low-level keyboard hook for HID barcode scanners: catches rapid keystrokes from the
// scanner regardless of which window is in front. The scanner types digits + Enter much faster
// than a person (~10-30 ms per key vs 100+ ms), so the hook collects keys that arrive faster
// than 60 ms apart and treats the result as a scan when it ends with Enter.

import (
	"log"
	"runtime"
	"strings"
	"sync"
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

func keyScanLoop() {
	for {
		if !getConfig().KeyScan {
			keyScanMu.Lock()
			keyScanOn_ = false
			keyScanMu.Unlock()
			select {
			case <-keyScanWake:
			case <-time.After(5 * time.Second):
			}
			continue
		}
		err := runKeyHook(func() bool { return !getConfig().KeyScan })
		if err != nil {
			log.Printf("keyscan: %v", err)
		}
		keyScanMu.Lock()
		keyScanOn_ = false
		keyScanMu.Unlock()
		select {
		case <-keyScanWake:
		case <-time.After(3 * time.Second):
		}
	}
}

func runKeyHook(stop func() bool) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	tid, _, _ := pGetTID.Call()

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
						go processScanCode(code)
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

	h, _, err := pSetHookEx.Call(whKeyboardLL, cb, 0, 0)
	if h == 0 {
		return err
	}
	keyScanMu.Lock()
	keyScanOn_ = true
	keyScanMu.Unlock()
	log.Println("keyscan: global keyboard hook active")

	done := make(chan struct{})
	defer close(done)
	go func() {
		t := time.NewTicker(500 * time.Millisecond)
		defer t.Stop()
		for {
			select {
			case <-done:
				return
			case <-t.C:
				if stop() {
					pPostThread.Call(tid, wmQuit, 0, 0)
					return
				}
			}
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
	log.Println("keyscan: global keyboard hook stopped")
	return nil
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

func processScanCode(code string) {
	code = cleanCode(strings.Map(func(r rune) rune {
		if r < 32 || r == 127 {
			return -1
		}
		return r
	}, code))
	if !scanCodeOK(code) {
		return
	}
	res := markFromScan("", code, "PC scanner (global hook)", "keyscan")
	pushPCFeed(pcEvent(res, code))
}
