#!/usr/bin/env bash
# Makes the call clips in dosa-board-app/voice/ (played by the Dosa Board on a TV that has no voice engine,
# e.g. the Panasonic kiosk TV). Needs espeak-ng and ffmpeg. Replace any clip with your own recording
# (WAV, 22050 Hz mono 16-bit) of the same name to change the voice.
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd); OUT="$HERE/voice"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$OUT"
say() { # name, words
  espeak-ng -v en-gb-x-rp -s 135 -p 58 -w "$T/$1.wav" "$2"
  ffmpeg -loglevel error -y -i "$T/$1.wav" -af "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=1:stop_threshold=-45dB:stop_duration=0.15,loudnorm=I=-14:TP=-1.5,apad=pad_dur=0.04" -ar 22050 -ac 1 -c:a pcm_s16le "$OUT/$1.wav"
}
i=0; for w in zero one two three four five six seven eight nine; do say "$i" "$w"; i=$((i+1)); done
for p in "a:ay" "b:bee" "c:see" "d:dee" "e:ee" "f:eff" "g:jee" "h:aitch" "i:eye" "j:jay" "k:kay" "l:ell" "m:em" "n:en" "o:oh" "p:pee" "q:queue" "r:are" "s:ess" "t:tee" "u:you" "v:vee" "w:double you" "x:ex" "y:why" "z:zee"; do say "${p%%:*}" "${p#*:}"; done
for w in token number numbers your dosa dosas is are ready kindly collect reminder for waiting at the counter and table order; do say "$w" "$w"; done
ls "$OUT" | wc -l
