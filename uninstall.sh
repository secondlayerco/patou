#!/usr/bin/env bash
# Removes everything install.sh and Patou created:
#   - the Whisper model and its folder (~/.local/share/patou, ~1.5 GB)
#   - session logs (~/.local/state/patou)
#   - the mod link in Herdr (~/.config/herdr-app/mods/patou)
#   - the shortcuts in Herdr's keys.json (any key bound to mod.open:patou or patou.submit)
#   - optional settings (~/.config/patou)
# whisper.cpp and sox are left installed: other tools may use them.
#
# Env: HERDR_APP_HOME (Herdr's folder).
set -euo pipefail

APP_HOME=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
DATA=$HOME/.local/share/patou
STATE=$HOME/.local/state/patou
CONFIG=$HOME/.config/patou
LINK=$APP_HOME/mods/patou

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

step "Stopping any Recording Session"
shopt -s nullglob
for s in "$STATE"/*/; do touch "$s/stop"; done
shopt -u nullglob
pkill -f "$DATA/models/" 2>/dev/null && sleep 1 || true
# A stopping session restores the sound volume itself; wait for it, then
# repair a volume left lowered by a session that died.
DUCK_FILE=$STATE/duck
for _ in $(seq 1 25); do [[ -f "$DUCK_FILE" ]] || break; sleep 0.2; done
if [[ -f "$DUCK_FILE" ]]; then
  read -r orig ducked _ <"$DUCK_FILE"
  if [[ "$(osascript -e 'output volume of (get volume settings)' 2>/dev/null)" == "$ducked" ]]; then
    osascript -e "set volume output volume $orig" && echo "restored sound volume to $orig"
  fi
  rm -f "$DUCK_FILE"
fi
echo "ok"

step "Removing the shortcuts"
KEYS=$APP_HOME/keys.json
if [[ -f "$KEYS" ]]; then
  python3 -I - "$KEYS" <<'PY'
import json, os, shutil, sys, time
path = sys.argv[1]
data = json.load(open(path))
removed = [(sec, key) for sec, keys in data.items() if isinstance(keys, dict)
           for key, action in list(keys.items()) if action in ("mod.open:patou", "patou.submit")]
if not removed:
    print("no binding found")
    sys.exit(0)
shutil.copy(path, f"{path}.before-patou-uninstall-{int(time.time())}")
for sec, key in removed:
    del data[sec][key]
    print(f"removed {key} from {sec}")
tmp = path + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
os.replace(tmp, path)
PY
else
  echo "no keys.json"
fi

step "Removing the mod"
if [[ -L "$LINK" ]]; then
  rm "$LINK" && echo "removed $LINK"
elif [[ -e "$LINK" ]]; then
  echo "$LINK is not a link made by install.sh; left in place"
else
  echo "not installed"
fi

step "Removing the model, logs and settings"
for d in "$DATA" "$STATE" "$CONFIG"; do
  if [[ -e "$d" ]]; then
    size=$(du -sh "$d" | cut -f1)
    rm -rf "$d" && echo "removed $d ($size)"
  fi
done

printf '\nDone. whisper.cpp and sox are still installed; remove them with:\n  brew uninstall whisper.cpp sox\n'
