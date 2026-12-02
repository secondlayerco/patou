#!/bin/sh
# Removes Patou: what "Remove Patou" in Settings runs, after taking the
# Toggle Shortcut out of keys.json and clearing the settings.
#   1. stops any Recording Session, download or Homebrew install
#   2. restores the sound volume if a session left it lowered
#   3. deletes the Models, logs (~/.local/share/patou, ~/.local/state/patou)
#   4. deletes the mod folder (only the link, when it is a link)
# whisper.cpp and sox stay installed.
# Usage: remove.sh <mod-folder>
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
MOD=$1
DATA=$HOME/.local/share/patou
STATE=$HOME/.local/state/patou

for s in "$STATE"/*/; do [ -d "$s" ] && touch "$s/stop"; done
[ -f "$DATA/download" ] && kill -TERM "$(sed -n 's/^pid=//p' "$DATA/download")" 2>/dev/null
[ -f "$DATA/brew.pid" ] && kill -TERM "$(cat "$DATA/brew.pid")" 2>/dev/null
# A stopping session restores the volume itself; wait up to 5 s for it.
i=0
while [ $i -lt 25 ] && pgrep -f "whisper-server -m $DATA/" >/dev/null; do sleep 0.2; i=$((i + 1)); done
pkill -f "whisper-server -m $DATA/" 2>/dev/null
pkill -f "$MOD/recorder.sh" 2>/dev/null
if [ -f "$STATE/duck" ]; then
  read -r orig ducked _ <"$STATE/duck"
  [ "$(osascript -e 'output volume of (get volume settings)' 2>/dev/null)" = "$ducked" ] && osascript -e "set volume output volume $orig"
fi

rm -rf "$DATA" "$STATE"
if [ -L "$MOD" ]; then rm -f "$MOD"; else rm -rf "$MOD"; fi
