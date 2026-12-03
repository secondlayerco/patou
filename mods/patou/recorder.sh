#!/usr/bin/env bash
# Patou Recorder: listens to the microphone, cuts speech into Utterances at
# pauses, transcribes each one with a local whisper-server and types it into
# the Target Pane (never pressing Enter).
#
# Usage: recorder.sh <target-terminal> <session-dir>
# Stop:  touch <session-dir>/stop   (remaining speech is flushed first)
#        touch <session-dir>/discard first to drop untyped speech instead
#        (the prompt was already sent: late words would land in the next one)
#
# Status for the Recording Indicator is written to <session-dir>/status.

set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

TARGET=$1
SESSION=$2

# Settings come from the mod (Patou settings), as environment variables.
MODEL=${PATOU_MODEL:-$HOME/.local/share/patou/models/ggml-medium.en.bin}
LANGUAGE=${PATOU_LANGUAGE:-en}            # or "auto" with a multilingual Model
SILENCE_LEVEL=${PATOU_SILENCE_LEVEL:-1%}  # below this counts as silence
PAUSE=${PATOU_PAUSE_SECONDS:-0.8}         # this much silence ends an Utterance
DUCK=${PATOU_DUCK:-10}                    # sound output during dictation, % of current (100: off)

HC=$(command -v hc || echo "$HOME/.local/bin/hc")
AUDIO="$SESSION/audio"
LAST=""
DRAFT="" # live transcription of the Utterance still being spoken
SERVER=""
REC=""

# --- Ducking ----------------------------------------------------------------
# The original volume is saved in DUCK_FILE ("<original> <ducked> <pid>") before
# lowering it, so a session that dies without restoring is repaired by the next
# one (or by Remove Patou). Only the session that ducked restores.
DUCK_FILE=$(dirname "$SESSION")/duck
volume() { osascript -e 'output volume of (get volume settings)' 2>/dev/null; }
set_volume() { osascript -e "set volume output volume $1" >/dev/null 2>&1; }

restore_volume() { # restore_volume <original> <ducked>: unless the user changed it since
  [[ "$(volume)" == "$2" ]] && set_volume "$1"
}

duck() {
  local orig ducked pid now
  ((DUCK < 100)) || return 0
  if [[ -f "$DUCK_FILE" ]]; then
    read -r orig ducked pid <"$DUCK_FILE"
    kill -0 "$pid" 2>/dev/null && return 0 # another session is still ducking
    restore_volume "$orig" "$ducked"        # left over from a session that died
    rm -f "$DUCK_FILE"
  fi
  [[ "$(osascript -e 'output muted of (get volume settings)' 2>/dev/null)" == false ]] || return 0
  now=$(volume)
  [[ "$now" =~ ^[0-9]+$ ]] && ((now > 0)) || return 0 # muted, silent, or no volume control
  set_volume $((now * DUCK / 100))
  echo "$now $(volume) $$" >"$DUCK_FILE"
}

unduck() {
  local orig ducked pid
  [[ -f "$DUCK_FILE" ]] || return 0
  read -r orig ducked pid <"$DUCK_FILE"
  [[ "$pid" == "$$" ]] || return 0
  restore_volume "$orig" "$ducked"
  rm -f "$DUCK_FILE"
}

status() { # status <state> [error]
  printf 'state=%s\nlast=%s\ndraft=%s\nerror=%s\n' "$1" "$LAST" "$DRAFT" "${2:-}" >"$SESSION/status.tmp" &&
    mv -f "$SESSION/status.tmp" "$SESSION/status"
}

FINISHED=""
finish() { # finish <state> [error]: the last status, then exit
  FINISHED=1
  status "$@"
  exit 0
}

cleanup() {
  [[ -n "$FINISHED" ]] || status error "The recorder stopped unexpectedly (see $SESSION)."
  [[ -n "$REC" ]] && kill "$REC" 2>/dev/null
  [[ -n "$PREVIEW_PID" ]] && kill "$PREVIEW_PID" 2>/dev/null
  [[ -n "$SERVER" ]] && kill "$SERVER" 2>/dev/null
  unduck
  rm -rf "$AUDIO" "$SESSION/preview.wav" "$SESSION/draft.txt"
}
trap cleanup EXIT
trap ':' INT # stopping goes through the stop file, so a stray ctrl+c can't skip the flush

fail() { finish error "$1"; }

target_field() { # target_field <json> <key>
  plutil -extract "$2" raw -o - - <<<"$1" 2>/dev/null
}

target_alive() {
  local info
  info=$("$HC" get "$TARGET" --json 2>/dev/null) || return 1
  [[ "$(target_field "$info" state)" == "live" ]]
}

# Types text into the Target Pane by attaching to it through a pseudo-terminal
# sized like the pane, so the pane is not resized. ctrl+\ detaches.
send() { # send <bytes>: exactly these bytes, as if typed
  local info cols rows
  info=$("$HC" get "$TARGET" --json 2>/dev/null) || return 1
  [[ "$(target_field "$info" state)" == "live" ]] || return 1
  cols=$(target_field "$info" cols)
  rows=$(target_field "$info" rows)
  { printf '%s' "$1"; sleep 0.1; printf '\034'; } | # 0.1 s lets the text go out before detaching
    script -q /dev/null /bin/sh -c 'stty cols "$1" rows "$2"; exec "$3" attach "$4"' \
      sh "${cols:-80}" "${rows:-24}" "$HC" "$TARGET" >/dev/null 2>&1 &
  local p=$! i
  # hc attach sometimes ignores ctrl+\ and would block the recorder forever; the text is out by then.
  for ((i = 0; i < 30; i++)); do
    kill -0 "$p" 2>/dev/null || { wait "$p"; return; }
    sleep 0.1
  done
  pkill -P "$p" 2>/dev/null
  kill "$p" 2>/dev/null
  wait "$p" 2>/dev/null
  return 0
}

deliver() { send "$1 "; } # an Utterance, then a space; never Enter

# Whisper's notes about non-speech ([BLANK_AUDIO], (keyboard clicking)) are
# dropped; control characters are removed so nothing can act as Enter.
clean() {
  sed -E 's/\[[^]]*\]//g; s/\([^)]*\)//g' | tr '\n\r\t' '   ' | tr -d '[:cntrl:]' |
    sed -E 's/[[:space:]]+/ /g; s/^ //; s/ $//'
}

transcribe() { # transcribe <wav>
  curl -sf --max-time 120 "http://127.0.0.1:$PORT/inference" \
    -F "file=@$1" -F response_format=text -F temperature=0.0
}

# Utterance files are complete once sox has moved on to the next one; with
# "all", the recording has ended and every file is complete.
process() { # process [all]
  local files=() f text
  shopt -s nullglob
  files=("$AUDIO"/u*.wav)
  shopt -u nullglob
  ((${#files[@]})) || return 0
  local n=${#files[@]}
  [[ "${1:-}" == all ]] || unset "files[$((n - 1))]"
  ((${#files[@]})) || return 0
  preview_cancel # an Utterance ended: its final text replaces any draft
  for f in "${files[@]}"; do
    # Skip fragments shorter than ~0.25 s (16 kHz, 16-bit mono).
    if (($(stat -f %z "$f") > 8044)); then
      status transcribing
      text=$(transcribe "$f" | clean)
      [[ -f "$SESSION/discard" ]] && return 0
      if [[ -n "$text" ]]; then
        if ! deliver "$text"; then
          rm -f "$f"
          return 1
        fi
        LAST=$text
      fi
    fi
    rm -f "$f"
    DRAFT=""
    status listening
  done
}

# Live draft for the Recording Indicator: re-transcribe the Utterance still
# being recorded (the newest file) whenever ~0.5 s more audio has arrived.
# Nothing is typed; the final text is delivered by process() after the pause.
# Drafts run in the background, one at a time, and are cancelled as soon as
# an Utterance ends, so the final transcription never waits behind a draft
# (whisper-server stops work on a request whose client disconnected).
PREVIEW_FILE=""
PREVIEW_SIZE=0
PREVIEW_PID=""

preview_cancel() {
  [[ -n "$PREVIEW_PID" ]] || return 0
  kill "$PREVIEW_PID" 2>/dev/null
  wait "$PREVIEW_PID" 2>/dev/null
  PREVIEW_PID=""
  rm -f "$SESSION/preview.wav" "$SESSION/draft.txt"
}

preview_collect() { # take a finished draft, if its Utterance is still being spoken
  [[ -n "$PREVIEW_PID" ]] || return 0
  kill -0 "$PREVIEW_PID" 2>/dev/null && return 0
  wait "$PREVIEW_PID" 2>/dev/null
  PREVIEW_PID=""
  if [[ -f "$PREVIEW_FILE" && -f "$SESSION/draft.txt" ]]; then
    DRAFT=$(clean <"$SESSION/draft.txt")
    status listening
  fi
  rm -f "$SESSION/preview.wav" "$SESSION/draft.txt"
}

preview() {
  local files=() f size
  preview_collect
  [[ -z "$PREVIEW_PID" ]] || return 0
  shopt -s nullglob
  files=("$AUDIO"/u*.wav)
  shopt -u nullglob
  ((${#files[@]})) || return 0
  f=${files[${#files[@]}-1]}
  size=$(stat -f %z "$f" 2>/dev/null) || return 0
  [[ "$f" == "$PREVIEW_FILE" ]] || { PREVIEW_FILE=$f; PREVIEW_SIZE=0; }
  # Wait for ~0.5 s of speech, then ~0.5 s more each time (16 kHz, 16-bit mono).
  ((size > 16044 && size - PREVIEW_SIZE >= 16000)) || return 0
  PREVIEW_SIZE=$size
  sox -q --ignore-length "$f" "$SESSION/preview.wav" 2>/dev/null || return 0
  curl -sf --max-time 60 "http://127.0.0.1:$PORT/inference" -o "$SESSION/draft.txt" \
    -F "file=@$SESSION/preview.wav" -F response_format=text -F temperature=0.0 &
  PREVIEW_PID=$!
}

free_port() {
  local p
  for p in $(seq 8178 8199); do
    nc -z 127.0.0.1 "$p" 2>/dev/null || { echo "$p"; return; }
  done
  return 1
}

# --- start ------------------------------------------------------------------

mkdir -p "$AUDIO"
# Session folders keep logs for debugging; drop the ones older than a day.
find "$(dirname "$SESSION")" -mindepth 1 -maxdepth 1 -type d -mtime +1 -exec rm -rf {} + 2>/dev/null
# A Recorder killed outright (crash, kill -9) leaves its whisper-server and rec
# running with no parent; stop those orphans (~2 GB of memory each server).
for pid in $(pgrep -f "whisper-server -m $MODEL|rec -q .*$(dirname "$SESSION")/"); do
  [[ "$(ps -o ppid= -p "$pid" | tr -d ' ')" == 1 ]] && kill "$pid" 2>/dev/null
done
status loading
[[ -f "$MODEL" ]] || fail "Model not found at $MODEL. Run install.sh."
command -v whisper-server >/dev/null || fail "whisper-server not found. Run: brew install whisper.cpp"
command -v rec >/dev/null || fail "rec not found. Run: brew install sox"
PORT=$(free_port) || fail "No free local port for whisper-server."

whisper-server -m "$MODEL" -l "$LANGUAGE" --host 127.0.0.1 --port "$PORT" \
  >"$SESSION/server.log" 2>&1 &
SERVER=$!

# Recording starts right away, so nothing said while the model loads is lost.
rec -q -c 1 -r 16000 -b 16 "$AUDIO/u.wav" \
  silence 1 0.1 "$SILENCE_LEVEL" 1 "$PAUSE" "$SILENCE_LEVEL" : newfile : restart \
  2>"$SESSION/rec.log" &
REC=$!
duck

until curl -s -o /dev/null "http://127.0.0.1:$PORT/"; do
  kill -0 "$SERVER" 2>/dev/null || fail "whisper-server stopped: $(tail -n 3 "$SESSION/server.log" | tr '\n' ' ')"
  [[ -f "$SESSION/discard" ]] && break # a plain stop still waits: what was said is typed first
  sleep 0.2
done
status listening

# --- listen -----------------------------------------------------------------

tick=0
while [[ ! -f "$SESSION/stop" ]]; do
  kill -0 "$REC" 2>/dev/null || fail "Microphone recording stopped: $(tail -n 3 "$SESSION/rec.log" | tr '\n' ' ')"
  if ((tick++ % 10 == 0)) && ! target_alive; then
    finish gone
  fi
  process || finish gone
  preview
  sleep 0.2
done

# --- flush ------------------------------------------------------------------

status flushing
preview_cancel
kill -TERM "$REC" 2>/dev/null # sox closes the current file cleanly (background jobs ignore INT)
wait "$REC" 2>/dev/null
REC=""
[[ -f "$SESSION/discard" ]] || process all || finish gone
finish stopped
