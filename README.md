# Patou

Voice dictation for the [Herdr](https://herdr.dev) desktop app, using a local
Whisper model. Press a shortcut to start talking, press it again to stop; what
you say is typed into the terminal that was focused when you started. Patou
never presses Enter.

Everything runs on your machine: no cloud service, and audio is deleted as
soon as it's transcribed.

## Install

```sh
brew install whisper.cpp sox
./install.sh                     # or: PATOU_KEY=cmd-shift-v ./install.sh
```

`install.sh` downloads the English medium Whisper model (~1.5 GB) to
`~/.local/share/patou/models/`, links `mod/` into `~/.config/herdr-app/mods/patou`
and binds the Toggle Shortcut (default `alt-/`, Option-/) in Herdr's `keys.json`,
after backing it up. Once you edit `keys.json`, Herdr stops adding new default
shortcuts to it on upgrade.

The first time you dictate, macOS asks to let **Herdr** use the microphone.

## Uninstall

```sh
./uninstall.sh
```

Removes the model (`~/.local/share/patou`, ~1.5 GB), session logs, settings,
the mod link and the Toggle Shortcut in `keys.json` (backed up first).
whisper.cpp and sox stay installed: `brew uninstall whisper.cpp sox`.

## Use

1. Focus a terminal (a shell, Claude Code, …).
2. Press Option-/ (`alt-/`). A small window shows ● REC, the elapsed time and the
   last thing typed. Drag it anywhere; it reopens there.
3. Talk. Each time you pause (~0.8 s), that stretch of speech is transcribed
   and typed, followed by a space. Text keeps going to the same terminal even
   if you focus another one.
4. Press Option-/ again (from anywhere) or click ✕. Whatever you were
   still saying is transcribed and typed before the session ends.

Also in the command palette: "Dictate (start/stop)".

## Settings

Optional, in `~/.config/patou/config` (shell syntax):

```sh
PATOU_DEVICE="MacBook Pro Microphone"  # input device name; default: system input
PATOU_PAUSE_SECONDS=0.8                # silence that ends an utterance
PATOU_SILENCE_LEVEL=1%                 # raise (2%, 3%) in a noisy room
PATOU_MODEL=~/.local/share/patou/models/ggml-medium.en.bin
PATOU_LANGUAGE=en
```

## How it works

- `mod/main.js`: the Recording Indicator, a Herdr mod opened as a floating
  window. `mod.open:patou` toggles it; opening starts a session, closing stops it.
- `mod/recorder.sh`: the Recorder, a background process started by the app (so macOS attributes the microphone to Herdr.app; herdr-core, a background service, only gets silence). `rec`
  (sox) writes one WAV per utterance, splitting at pauses; a local
  `whisper-server` keeps the model loaded and transcribes each file; the text is
  typed by attaching to the target terminal (`hc attach`, through a
  pseudo-terminal sized like it). `hc send` isn't used because it presses Enter.
- Session logs: `~/.local/state/patou/<session>/` (`server.log`, `rec.log`),
  kept for a day.

Vocabulary: see [GLOSSARY.md](GLOSSARY.md).
