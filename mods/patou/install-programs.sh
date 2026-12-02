#!/bin/sh
# Installs the programs Patou needs with Homebrew, in the background.
# Usage: install-programs.sh <status-dir> <formula>...
# Writes <status-dir>/brew.pid while running, then brew.exit and brew.log.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
DIR=$1
shift
mkdir -p "$DIR"
rm -f "$DIR/brew.exit"
echo $$ >"$DIR/brew.pid"
HOMEBREW_NO_AUTO_UPDATE=1 brew install "$@" >"$DIR/brew.log" 2>&1
echo $? >"$DIR/brew.exit"
rm -f "$DIR/brew.pid"
