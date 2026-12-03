# Patou

Voice dictation into the focused terminal with a local Whisper model (macOS).
Press ⌥/ and talk: a small floating window shows a pulsing red dot, ● REC, the
elapsed time and a live draft of what you're saying, and each sentence is typed
into the terminal that was focused when you started, followed by a space.
Press Enter to send what you said, or Esc (or ⌥/ again) to stop without
sending. A Settings tab picks the model, the shortcut and how
dictation behaves, and doubles as first-run Setup.

![Patou](preview.png)

## What you see

**REC window** (a frameless floating window, `overlay.kind: "window"`, key
`patou`, so it reopens where it was dragged; it holds the keyboard for Enter and Esc):
one row 420px wide, 12px/8px padding, 10px gap, rounded 10px, 1px `border`,
`popover` background, 12px text.

- Left: a 10px dot in `ansi1` (red), opacity looping 0.35 → 1 every 1200ms,
  4px from the top; after Enter, a 12px spinner in `working` instead, the
  first line becomes "Sending…" alone and the footer "esc cancels".
- Middle, a column with a 2px gap:
  - `REC` semibold `foreground`, then the time `m:ss` in `muted`, then the
    state in `dim`: Starting…, Loading model…, Listening, Finishing….
  - The last typed text as `✓ <text>` in `dim`, truncated to one line; before
    anything is typed, "Speak, text goes to t7" (the terminal's address).
  - The live draft in `foreground`, at most 54px tall, only its last 160
    characters (prefixed with …).
  - A footer in 11px `dim`: "⏎ sends  ·  esc or ⌥/ stops". The key shown is
    the one bound in keys.json, written with Mac symbols (⌃⌥⇧⌘ order).
- Right: a ✕ (6px/2px padding, rounded 4px, `dim`, hover `hover` background
  and `foreground` text) that stops dictation.
- The OS window title becomes "● REC · Herdr" while it is open.

**Settings tab** (a tab named "Patou" whose only pane is the mod with props
`{view: "settings"}`): a scrolling column, max 640px wide, 24px padding, 24px
between sections, `background` color.

- Title "Patou" 18px semibold, then one muted line describing it.
- **Setup card**, only while something is missing: `blocked` at 8% opacity
  background with a 25% `blocked` border, rounded 8px, title "Setup" and three
  steps, each with ✓ (`ansi2`) or ○ (`dim`):
  - Programs: "Patou needs whisper.cpp and sox", an "Install with Homebrew"
    button (solid primary) next to "or run: brew install whisper.cpp sox"; a
    spinner with "Installing… this can take a few minutes." while it runs; the
    last lines of Homebrew's output in `ansi1` if it fails. Without Homebrew:
    "Install Homebrew first" and an "Open brew.sh" button. Without `hc`:
    "Reinstall Herdr".
  - Speech model: "Download one below. Medium is a good first choice."
  - Microphone: "Test microphone"; during the test a red dot and "Say
    something… 3, 2, 1"; then the result (see below).
- Sections, each a 13px semibold title, a 12px `dim` note and its controls:
  - **Speech model:** three cards (rounded 8px, 1px border, `accent` border on
    the installed one): name, size in `dim`, a muted one-line description, and
    on the right "✓ In use" + "Remove" (a second click confirms, "Click again
    to remove") for the installed model, "Download and use" for others, or a
    220px progress bar (6px, `accent` on `raised`), the percentage and
    "Cancel" while downloading; "Checking…" with a spinner while verifying;
    errors in `ansi1` under the card with "Try again". A clicked button
    whose work takes time (Download, Cancel, Remove, Install, Test microphone)
    turns `raised` with a 12px spinner before its label until the work ends;
    Download keeps it until the progress bar shows.
  - **Shortcut:** the key in a pill ("⌥/") and "Change". Changing shows "Press
    the new shortcut…" with an `accent` border and "Cancel"; refusals and
    conflicts appear under it ("⇧⌘T is already used for tab.new. Use it for
    Patou instead?" with "Use ⇧⌘T" and "Cancel"); success in `ansi2`.
  - **Language**, only when the installed model is multilingual: chips for
    Auto-detect, English, French, Spanish, German, Italian, Portuguese, Dutch,
    Japanese, Chinese and Other… (which shows a text field for a 2-letter
    code).
  - **Sound while dictating:** chips Unchanged, 50%, 25%, 10% (default).
  - **Pause before typing:** chips 0.6 s, 0.8 s (default), 1.2 s.
  - **Room:** chips Quiet (default), Noisy.
  - **Microphone** (once the test passed): "Test again" and its result.
  - A `dim` line: "Changes apply from the next time you start dictating."
  - **Remove:** "Remove Patou…", which expands to what gets deleted (with the
    model's size) and a red "Remove Patou" button and "Cancel".
  - "Patou 1.1.0" in 11px `dim`.
- Chips: 10px/4px padding, rounded 6px, 1px border; selected: `accent` border
  and `accent` at 13% background; others: `border` and `muted` text.

## How it behaves

- **Toggle Shortcut** `alt-/` → `mod.open:patou` (in the `global` section):
  opens the REC window, or closes it if open. Opening starts a Recording
  Session for the focused terminal (the Target Pane); closing it (shortcut or
  ✕) stops it: speech not typed yet is transcribed and typed first.
- **Send:** Enter in the REC window shows the spinner and "Sending…" at
  once, stops listening, waits (up to 30 s) for the remaining speech to be
  typed, then presses Enter in the Target Pane and closes.
  If typing takes longer, an error toast says so and Enter is not pressed.
  Esc closes the window like the shortcut, also while finishing: Enter is then
  not pressed. Enter or Esc while the model loads still types what was said.
- Closing a session gives the keyboard back to the Target Pane.
- With no terminal focused: a warning toast "Focus a terminal, then start
  dictating." and the window closes.
- If Setup isn't complete (no model, or whisper.cpp/sox/hc missing), the
  shortcut opens the Settings tab instead (selecting it if already open), with
  a toast "Finish setting up Patou to start dictating." An untested
  microphone doesn't block dictation.
- **Utterances:** each time the speaker is silent for the pause setting, that
  stretch of speech is transcribed and typed with a trailing space. Bracketed
  and parenthesised noise tags (`[BLANK_AUDIO]`, `(music)`) are dropped. Text
  keeps going to the Target Pane even if focus moves.
- **Live draft:** every 0.5s of new audio, the utterance still being spoken is
  transcribed for the window only.
- **Prompt Sent:** when the prompt is sent from the terminal itself (the
  Target Pane's `turn` count goes up, or it starts `working` when it wasn't
  at the start), the session ends at once without typing the rest.
- **Target closed:** the session ends with an error toast "The target terminal
  closed; dictation stopped."
- **Errors** (model missing, server failed, recorder died) end the session with
  an error toast holding the reason.
- **Ducking:** the system output volume is set to the "Sound while dictating"
  percentage of its level for the session and restored after, unless the
  person changed it meanwhile; nothing happens if it's muted or 0. A session
  that died without restoring is repaired by the next one.
- **Model download:** runs in the background (closing Settings doesn't stop
  it), resumes an interrupted file, checks SHA-256, marks the model as
  installed, then deletes the other models as soon as no session uses them.
  One download runs at a time: starting another stops the first.
- **Microphone test:** records 3 s from the default input; peak below 0.001:
  "Only silence came through" + where to allow Herdr in Privacy & Security and
  an "Open Microphone settings" button; below 0.02: "Very quiet"; else "Your
  voice came through. You're ready to dictate."
- **Changing the shortcut:** keys need ⌘, ⌃ or ⌥; ⌃ + a lone letter or `[`
  and ⌥ + a lone letter or digit are refused (terminals and keyboards need
  them). A key used by another action asks before taking it, and is removed
  from its other places. Patou's previous binding is removed. keys.json is
  backed up next to itself (`keys.json.before-patou-<ms>`) on every change.
- **Remove Patou:** removes the shortcut (backup kept), clears settings, then
  in the background stops sessions, downloads and Homebrew, restores the
  volume, deletes `~/.local/share/patou` and `~/.local/state/patou`, and last
  the mod folder (only the link if it's a symlink).

## Built from

- Files in `mods/patou/`: `mod.json`, `main.js` (picks the view), `rec.js`
  (REC window), `settings-view.js` (Settings/Setup), `settings.js` (settings,
  model list, keys.json), `recorder.sh`, `download.sh`, `install-programs.sh`,
  `remove.sh` (all executable).
- `mod.json`: `"place": "none"`, `"overlay": {"kind": "window", "key":
  "patou", "frame": "none"}`, palette entries "Dictate (start/stop)" →
  `mod.open {name: "patou"}` and "Patou settings" → `tab.new {name: "Patou",
  mod: "patou", props: {view: "settings"}}`, and `"version"`.
- `main.js` reads `props()` (not init's argument): `view === "settings"` →
  Settings; `overlay` set and not `checking()` → REC window; anything else
  renders an empty `div()`.
- herdr: `exec`, `focused`, `terminals` (`turn`, `status`), `panes` (find an
  open Settings tab by `mod`), `run` (`tab.select`, `tab.new`), `notify`,
  `closeOverlay(props().overlay)`, `setWindowTitle`, `readTextFile`,
  `cx.focus_handle()` with `.track_focus` and `.on_key_down` (REC window
  keys), `run("pane.focus")`,
  `writeTextFile` (keys.json with the old text as `expected`),
  `shared`/`setShared("patou.settings")`, `appHome`, `home`, `theme`.
  gpui-base: `h_flex`, `v_flex`, `Input`, `InputState`; gpui-kit `svg` with
  `mods/workspace-chrome/spinner.svg` `.spin(900)`.
- Programs (Homebrew `whisper.cpp` and `sox`): `whisper-server -m <model> -l
  <lang> --host 127.0.0.1 --port <first free from 8178>`, `rec -q -c 1 -r 16000
  -b 16 u.wav silence 1 0.1 <level> 1 <pause> <level> : newfile : restart` (one
  WAV per utterance), `curl … /inference -F file=@… -F response_format=text -F
  temperature=0.0`, `sox --ignore-length` to snapshot the WAV still being
  written, `hc get <t> --json` + `plutil` for the terminal size, `hc attach`,
  `osascript` for the volume, `curl -C -` and `shasum -a 256` for downloads.
- Models (whisper.cpp's Hugging Face repo, `resolve/main/<file>`):
  `ggml-small.en.bin` (487614201 bytes, sha256 c6138d6d…41e5d),
  `ggml-medium.en.bin` (1533774781, cc37e934…a4356, the default),
  `ggml-large-v3-turbo-q5_0.bin` (574041195, 39422170…a7e2, multilingual).
  Full hashes in `settings.js`.
- State: `~/.local/share/patou/models/` (+ `current` naming the installed
  model, `download` status, `brew.*`), `~/.local/state/patou/<session-ms>/`
  (`status` with `state=/last=/draft=/error=` lines, `stop` and `discard`
  marker files, logs), `~/.local/state/patou/duck` ("orig ducked pid").

## Watch out

- **Microphone:** the Recorder must be started by the app (`exec` with `nohup …
  &`). Started from a herdr-core terminal (`hc run`), macOS gives it silence
  with no permission prompt, because herdr-core is a background service.
- **Typing:** `hc send` always presses Enter and `hc keys` can't type `! ? :
  " ( )`. Type with `printf '%s' text; sleep 0.1; printf '\034'` piped into
  `script -q /dev/null sh -c 'stty cols C rows R; exec hc attach t7'`, with the
  pty sized like the target (else the pane is resized); Ctrl-\ detaches.
  `hc attach` sometimes ignores Ctrl-\: kill it after 3 s, the text is out by
  then. Enter is pressed with `hc keys <t> enter`.
- Click handlers that await must run in `cx.spawn(async (cx) => …)`: a `cx`
  kept across an `await` no longer redraws.
- `whisper-stream` re-transcribes a sliding window and duplicates text; split
  utterances with sox instead.
- In the non-interactive bash Recorder, background jobs ignore SIGINT: stop
  `rec` with SIGTERM (sox closes the WAV cleanly). `trap '' INT` is inherited
  by children; use `trap ':' INT`. Under `set -u`, `unset 'a[${#a[@]}-1]'`
  fails; compute the index first.
- whisper-server cancels a request when its client disconnects: kill the
  in-flight draft request before transcribing a finished utterance.
- A killed Recorder leaves `whisper-server` and `rec` running; kill orphans
  (ppid 1) for this models folder at start.
- `exec` is capped at 10 minutes and doesn't stream: run downloads and Homebrew
  detached and poll files (`stat -f %z` of the `.part`).
- Herdr reloads the mod on every file save, which disrupts a running session.
- `localStorage` is per props, so the REC window and Settings tab wouldn't
  share it: settings use `shared()`.
- Keys bound in keys.json's global section fire their action before the
  Settings tab sees them, so capturing such a key may trigger it.
- Paths assume the folder is `mods/patou`; renaming it on a name clash means
  updating `appHome()/mods/patou` in the JS files.
- macOS only (`osascript`, `stat -f`, `plutil`, Homebrew paths).

## Done when

- ⌥/ in a focused terminal opens the REC window; speaking a sentence and
  pausing types it there with a trailing space and no Enter; the draft shows
  while speaking.
- ⌥/ again types the last words, then closes the window and restores volume.
- Enter mid-sentence shows the spinner, types the last words, then sends the
  prompt and closes the window. Esc closes it without sending.
- In Claude Code, sending the prompt from the terminal closes the window
  within a second, typing nothing more.
- With no model installed, ⌥/ opens the Settings tab with the Setup card.
- One click on "Download and use" shows the spinner, then the progress bar,
  also right after another download finished.
- Downloading Small shows progress, survives closing the tab, and leaves only
  `ggml-small.en.bin` and `current` in the models folder.
- With Large Turbo installed, the Language section appears and French speech
  with "French" selected comes out in French.
- Changing the shortcut to ⌃⌥D updates keys.json (backup present) and the REC
  footer shows "esc or ⌃⌥D stops"; ⌥E is refused.
- Test microphone reports "Your voice came through" when speaking.
- Remove Patou leaves no `~/.local/share/patou`, `~/.local/state/patou`,
  `mods/patou` or `mod.open:patou` binding.
