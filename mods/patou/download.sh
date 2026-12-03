#!/usr/bin/env bash
# Downloads a Model and makes it the installed one.
#
# Usage: download.sh <id> <url> <sha256> <file>
#   <file> is the Model's final path; it downloads to <file>.part, resuming a
#   previous attempt, and checks the SHA-256 before moving it into place.
# Then it names <id> in models/current and deletes the other Models, each
# once no Recording Session uses it.
#
# Progress is the size of <file>.part. Status goes to ~/.local/share/patou/download:
#   model=<id> pid=<pid> state=downloading|verifying|done|error error=<text>
# Stop: kill -TERM <pid> (the partial file is deleted).

set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

ID=$1
URL=$2
SHA=$3
FILE=$4
DIR=$(dirname "$FILE")
STATUS=$(dirname "$DIR")/download
CURL=""

status() {
  printf 'model=%s\npid=%s\nstate=%s\nerror=%s\n' "$ID" "$$" "$1" "${2:-}" >"$STATUS.tmp" && mv -f "$STATUS.tmp" "$STATUS"
}

cancel() {
  [[ -n "$CURL" ]] && kill "$CURL" 2>/dev/null
  rm -f "$FILE.part"
  grep -qx "pid=$$" "$STATUS" 2>/dev/null && rm -f "$STATUS" # a newer download may own it by now
  exit 0
}
trap cancel TERM INT

# One download at a time: two writing the same .part corrupt it. The newest click wins.
if [[ -f "$STATUS" ]]; then
  old=$(sed -n 's/^pid=//p' "$STATUS")
  if [[ -n "$old" && "$old" != "$$" ]] && kill -0 "$old" 2>/dev/null; then
    kill -TERM "$old" 2>/dev/null
    for _ in $(seq 1 50); do kill -0 "$old" 2>/dev/null || break; sleep 0.1; done
  fi
fi

mkdir -p "$DIR"
status downloading
curl -fsSL --retry 3 -C - -o "$FILE.part" "$URL" &
CURL=$!
if ! wait "$CURL"; then
  status error "The download failed. Check your connection and disk space, then try again."
  exit 1
fi
CURL=""

status verifying
if [[ "$(shasum -a 256 "$FILE.part" | cut -d' ' -f1)" != "$SHA" ]]; then
  rm -f "$FILE.part"
  status error "The downloaded file was damaged and has been deleted. Try again."
  exit 1
fi
mv -f "$FILE.part" "$FILE"
printf '%s\n' "$ID" >"$DIR/current"
status done

# Delete the other Models once no session uses them (a session started
# before the switch keeps its Model until it ends). Gives up after a day.
# Stops when another switch has happened since: that download cleans up then.
for _ in $(seq 1 43200); do
  [[ "$(cat "$DIR/current" 2>/dev/null)" == "$ID" ]] || break
  left=0
  for f in "$DIR"/*.bin; do
    [[ -e "$f" && "$f" != "$FILE" ]] || continue
    if pgrep -f "whisper-server -m $f" >/dev/null; then left=1; else rm -f "$f"; fi
  done
  ((left)) || break
  sleep 2 &
  wait $! # so a newer download's TERM stops this at once
done
exit 0
