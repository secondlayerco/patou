# Patou

Voice dictation for the [Herdr](https://herdr.dev) desktop app, using a local
Whisper model. Press a shortcut to start talking, press it again to stop; what
you say is typed into the terminal that was focused when you started. Patou
presses Enter only if you stop with the Submit shortcut.

Everything runs on your machine: no cloud service, and audio is deleted as
soon as it's transcribed.

## Install

```sh
brew install whisper.cpp sox
./install.sh                     # or: PATOU_KEY=cmd-shift-v PATOU_SUBMIT_KEY=cmd-enter ./install.sh
```

`install.sh` downloads the English medium Whisper model (~1.5 GB) to
`~/.local/share/patou/models/`, links `mod/` into `~/.config/herdr-app/mods/patou`
and binds two shortcuts in Herdr's `keys.json`, after backing it up: Toggle
(default `alt-/`, Option-/) and Submit (default `alt-enter`, Option-Enter).
Herdr shortcuts apply in every terminal, so programs no longer receive
Option-Enter (some use it for a new line); pick another with `PATOU_SUBMIT_KEY`. Once you edit `keys.json`, Herdr stops adding new default
shortcuts to it on upgrade.

The first time you dictate, macOS asks to let **Herdr** use the microphone.

## Uninstall

```sh
./uninstall.sh
```

Stops any dictation (restoring the sound volume), then removes the model
(`~/.local/share/patou`, ~1.5 GB), session logs, settings, the mod link and both
shortcuts in `keys.json` (backed up first).
whisper.cpp and sox stay installed: `brew uninstall whisper.cpp sox`.

## The model

- **What:** Whisper medium, English only (`ggml-medium.en.bin`, 1.53 GB),
  from whisper.cpp's official Hugging Face repo.
- **Where:** `~/.local/share/patou/models/`, outside the repo, so it is never
  committed and survives moving or deleting the checkout.
- **Download:** by `install.sh`, verified against a pinned SHA-256; a bad
  download is deleted, an interrupted one resumes on the next run, and a valid
  model already in place is not downloaded again.
- **Memory:** loaded only while you dictate. Each Recording Session starts a
  local `whisper-server` (127.0.0.1, first free port from 8178), which keeps the
  model in memory (~1.5–2 GB) for every Utterance and live draft, and is shut
  down when the session ends, also on errors or when the target terminal
  closes. Between sessions nothing of Patou runs.
- **Cost:** loading takes ~1 s at the start of each session ("Loading
  model…"). Recording starts immediately, so nothing said meanwhile is lost.
  Transcribing an Utterance takes ~0.7 s on Apple Silicon.
- **Another model:** set `PATOU_MODEL` (and `PATOU_LANGUAGE` for non-English
  models) in the settings below; download the file yourself.
- **Removal:** `./uninstall.sh`, or `rm -rf ~/.local/share/patou`.

## Use

1. Focus a terminal (a shell, Claude Code, …).
2. Press Option-/ (`alt-/`). A small window shows ● REC, the elapsed time and the
   last thing typed. Drag it anywhere; it reopens there.
3. Talk. The window shows a live draft of what you're saying (updated about
   every half-second; the last words may still change). Each time you pause
   (~0.8 s), that stretch of speech is transcribed and typed, followed by a
   space. Text keeps going to the same terminal even if you focus another one.
4. Press Option-/ again (from anywhere) or click ✕. Whatever you were
   still saying is transcribed and typed before the session ends.
   Or press **Option-Enter** to stop the same way and then press Enter once,
   after the last words are typed, e.g. to send a prompt. With no dictation
   running, Option-Enter does nothing.

While dictating, the computer's sound (music, videos…) is lowered to 10% of its
level, and restored once the last words are typed. If you change the volume
during dictation, Patou leaves your new level alone. Nothing happens if the
sound is muted or at 0. If a session dies before restoring, the next session
(or `uninstall.sh`) restores it.

Also in the command palette: "Dictate (start/stop)".

## Settings

Optional, in `~/.config/patou/config` (shell syntax):

```sh
PATOU_DEVICE="MacBook Pro Microphone"  # input device name; default: system input
PATOU_PAUSE_SECONDS=0.8                # silence that ends an utterance
PATOU_SILENCE_LEVEL=1%                 # raise (2%, 3%) in a noisy room
PATOU_MODEL=~/.local/share/patou/models/ggml-medium.en.bin
PATOU_LANGUAGE=en
PATOU_DUCK=10                          # sound during dictation, % of its level (0: mute, 100: off)
```

## How it works

- `mod/main.js`: the Recording Indicator, a Herdr mod opened as a floating
  window. `mod.open:patou` toggles it; opening starts a session, closing stops it.
- `mod/recorder.sh`: the Recorder, a background process started by the app.
  `rec` (sox) writes one WAV per utterance, splitting at pauses; a local
  `whisper-server` transcribes each finished file once (the text is typed) and
  re-transcribes the one still being recorded for the live draft (shown only).
  Audio files are deleted as soon as they're transcribed.
- Typing: by attaching to the target terminal (`hc attach`, through a
  pseudo-terminal sized like it, so the pane isn't resized). `hc send` isn't
  used because it presses Enter; `hc keys` can't type `! ? : " ( )`.
- Microphone: the Recorder must be started by the app, so macOS attributes the
  microphone to Herdr.app. Started from a herdr-core terminal (a background
  service) it gets silence, with no permission prompt.
- Session logs: `~/.local/state/patou/<session>/` (`server.log`, `rec.log`),
  kept for a day.

## Ideas to test

- **Keep the model warm:** keep `whisper-server` running for a few minutes
  after a session, so the next one starts instantly instead of after ~1 s, at
  the cost of ~1.5–2 GB of memory during that time. Measure the real start-up
  delay and memory use before deciding.

Vocabulary: see [GLOSSARY.md](GLOSSARY.md).
