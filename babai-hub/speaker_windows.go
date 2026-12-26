package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"
)

// agentSpeakLoop runs in the tray agent (the user's session, which owns the sound card): it takes the
// calls the worker has planned and says them with the Windows voice on the default speaker.
func agentSpeakLoop(port int) {
	c := &http.Client{Timeout: 3 * time.Second}
	for {
		time.Sleep(time.Second)
		func() {
			defer func() {
				if r := recover(); r != nil {
					log.Printf("speaker agent: %v", r)
				}
			}()
			resp, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/window/speak", port))
			if err != nil {
				return
			}
			var st struct {
				Say   []string `json:"say"`
				Voice string   `json:"voice"`
			}
			json.NewDecoder(resp.Body).Decode(&st)
			resp.Body.Close()
			for _, t := range st.Say {
				if err := speakNow(t, st.Voice); err != nil {
					log.Printf("speaker agent: %v", err)
				}
			}
		}()
	}
}

func speakNow(text, voice string) error {
	ps := `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ` +
		`if ($env:BABAI_VOICE) { try { $s.SelectVoice($env:BABAI_VOICE) } catch {} }; $s.Rate = -1; ` +
		`$s.SetOutputToDefaultAudioDevice(); $s.Speak($env:BABAI_TEXT); $s.Dispose()`
	cmd := hiddenCmd("powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps)
	cmd.Env = append(os.Environ(), "BABAI_TEXT="+voiceText(text), "BABAI_VOICE="+voice)
	if err := cmd.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		return err
	case <-time.After(30 * time.Second):
		_ = cmd.Process.Kill()
		return os.ErrDeadlineExceeded
	}
}
