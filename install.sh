#!/usr/bin/env bash
# Installs Patou into the Herdr app:
#   1. checks whisper.cpp and sox are installed
#   2. downloads and verifies the Whisper model (English medium, ~1.5 GB)
#   3. links the mod into ~/.config/herdr-app/mods/patou
#   4. binds the shortcuts in keys.json: Toggle (default alt-/, Option-/) and
#      Submit (default alt-enter, Option-Enter: stop, then press Enter)
#
# Env: PATOU_KEY, PATOU_SUBMIT_KEY (shortcuts), HERDR_APP_HOME (Herdr's folder).
set -euo pipefail

REPO=$(cd "$(dirname "$0")" && pwd)
APP_HOME=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
KEY=${PATOU_KEY:-alt-/}
SUBMIT_KEY=${PATOU_SUBMIT_KEY:-alt-enter}
MODEL_DIR=$HOME/.local/share/patou/models
MODEL=$MODEL_DIR/ggml-medium.en.bin
MODEL_URL=https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.en.bin
MODEL_SHA256=cc37e93478338ec7700281a7ac30a10128929eb8f427dda2e865faa8f6da4356
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

step "Checking dependencies"
missing=()
command -v whisper-server >/dev/null || missing+=(whisper.cpp)
command -v rec >/dev/null || missing+=(sox)
command -v hc >/dev/null || die "hc (herdr-core) not found. Install and open Herdr.app first."
[[ -d "$APP_HOME" ]] || die "$APP_HOME not found. Open Herdr.app once first."
((${#missing[@]} == 0)) || die "missing: ${missing[*]}. Run: brew install ${missing[*]}"
echo "ok"

step "Whisper model"
mkdir -p "$MODEL_DIR"
if [[ -f "$MODEL" ]] && [[ "$(shasum -a 256 "$MODEL" | cut -d' ' -f1)" == "$MODEL_SHA256" ]]; then
  echo "already downloaded: $MODEL"
else
  echo "downloading $MODEL_URL"
  curl -fL --progress-bar -C - -o "$MODEL.part" "$MODEL_URL"
  echo "verifying checksum"
  [[ "$(shasum -a 256 "$MODEL.part" | cut -d' ' -f1)" == "$MODEL_SHA256" ]] ||
    { rm -f "$MODEL.part"; die "checksum mismatch; download removed, run install.sh again"; }
  mv -f "$MODEL.part" "$MODEL"
  echo "saved: $MODEL"
fi

step "Linking the mod"
chmod +x "$REPO/mod/recorder.sh"
LINK=$APP_HOME/mods/patou
if [[ -e "$LINK" && ! -L "$LINK" ]]; then
  die "$LINK exists and is not a link; move it away first"
fi
ln -sfn "$REPO/mod" "$LINK"
echo "$LINK -> $REPO/mod"

step "Binding $KEY (toggle) and $SUBMIT_KEY (submit)"
KEYS=$APP_HOME/keys.json
python3 -I - "$KEYS" "$KEY" "$SUBMIT_KEY" <<'PY'
import json, os, shutil, sys, time
path, toggle, submit = sys.argv[1:4]
data = json.load(open(path)) if os.path.exists(path) else {}
glob = data.setdefault("global", {})
changed = False
for key, action, env in ((toggle, "mod.open:patou", "PATOU_KEY"), (submit, "patou.submit", "PATOU_SUBMIT_KEY")):
    current = glob.get(key)
    if current == action:
        print(f"{key}: already bound")
    elif current is not None:
        print(f"{key} is already bound to {current!r}; not changed. Re-run with {env}=<another key>.")
    else:
        glob[key] = action
        changed = True
        print(f"bound {key} -> {action}")
if changed:
    if os.path.exists(path):
        shutil.copy(path, f"{path}.before-patou-{int(time.time())}")
        print("(backup saved next to keys.json)")
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)
PY
[[ -f "$APP_HOME/keys.error" ]] && { cat "$APP_HOME/keys.error"; die "Herdr rejected keys.json"; }

step "Checking the mod"
if command -v herdr-app >/dev/null; then
  herdr-app check "$LINK"
fi

printf '\nDone. Focus a terminal in Herdr and press %s to start dictating, again to stop\n' "$KEY"
printf '(or %s to stop and press Enter).\n' "$SUBMIT_KEY"
printf 'The first time, macOS asks to let "Herdr" use the microphone.\n'
