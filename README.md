# Patou

Voice dictation for the [Herdr](https://herdr.dev) desktop app, with a Whisper
model that runs on your Mac. Press ⌥/ (Option-/) and talk: what you say is
typed into the terminal that was focused, a sentence at a time, while a small
window shows ● REC and a live draft. Press Enter to send what you said, or
Esc (or ⌥/ again) to stop without sending.

![Patou](preview.png)

**macOS only.** No cloud service: audio stays on your Mac and is deleted as
soon as it's transcribed.

## What Patou does on your Mac

Before you add it, so you know:

- **Runs programs:** `whisper-server` (whisper.cpp) to transcribe, `rec` and
  `sox` to record, `hc` (Herdr's own) to type into the terminal and press
  Enter when you send, `osascript` to lower and restore the sound volume, `brew` if you ask Setup to install
  the programs, `curl` to download the model, and `open` when you click
  "Open Microphone settings" or "Open brew.sh".
- **Uses the network** only to download the speech model you pick, from
  whisper.cpp's official Hugging Face repo
  (`huggingface.co/ggerganov/whisper.cpp`), checked against a SHA-256 written
  in Patou. Nothing else is sent anywhere.
- **Uses the microphone**, only while the REC window is open. macOS asks to
  let Herdr use it the first time.
- **Writes outside its folder:** the model in `~/.local/share/patou`
  (0.5–1.5 GB), session logs in `~/.local/state/patou` (kept a day), and its
  shortcut in Herdr's `keys.json` (backed up first).

## Install

Ask your agent in Herdr to add Patou from herdr.dev/mods, or copy
`mods/patou` into `~/.config/herdr-app/mods/` and add `keys.json`'s binding
(`"alt-/": "mod.open:patou"` in the `global` section) to your own
`~/.config/herdr-app/keys.json`.

Then press ⌥/ (or run "Patou settings" from the command palette). Patou opens
its **Setup**:

1. **Programs:** installs whisper.cpp and sox with Homebrew in one click (or
   run `brew install whisper.cpp sox` yourself).
2. **Speech model:** download one (see below). Medium is the default.
3. **Microphone:** a 3-second test. If only silence comes through, turn on
   Herdr in System Settings → Privacy & Security → Microphone, then quit and
   reopen Herdr.

## Use

1. Focus a terminal (a shell, Claude Code…).
2. Press ⌥/. A small window shows ● REC, the time, a live draft of what you're
   saying and the last thing typed. Drag it anywhere; it reopens there.
3. Talk. Each time you pause (0.8 s by default), that stretch of speech is
   typed, followed by a space. Text keeps going to the same terminal even if
   you focus another one.
4. Press Enter to send: Patou stops listening, types what you were still
   saying, then presses Enter in the terminal.
5. Or press Esc, ⌥/ again (from anywhere) or click ✕ to stop without sending.
   What you were still saying is typed before it stops.

The REC window holds the keyboard while it is open, so Enter and Esc reach
Patou. To type in the terminal while dictating, click it first. If you then
send an agent's prompt from the terminal yourself, dictation ends at once:
speech not typed yet is dropped, since it would land in the agent's next
prompt.

While you dictate, music and videos are lowered to 10% of their volume, and
restored once the last words are typed (unless you changed the volume in the
meantime).

## Settings

"Patou settings" in the command palette opens a tab with:

- **Speech model:** one is kept on disk at a time.

  | Model | Size | Languages | Notes |
  |---|---|---|---|
  | Small | 488 MB | English | Fastest, decent accuracy |
  | Medium | 1.5 GB | English | Most accurate, the default |
  | Large Turbo | 574 MB | 99 languages | Fast and accurate (quantized large-v3-turbo) |

  Switching downloads the new one in the background (resumable), checks it,
  then deletes the old one once no dictation uses it.
- **Shortcut:** click Change and press the new keys.
- **Language** (Large Turbo only): auto-detect, or a fixed language, which is
  more accurate.
- **Sound while dictating:** unchanged, 50%, 25% or 10%.
- **Pause before typing:** 0.6, 0.8 or 1.2 s.
- **Room:** Noisy if background sound gets typed or dictation never pauses.
- **Microphone:** test again.

Changes apply from the next time you start dictating.

## Memory and speed

The model is loaded only while you dictate: each session starts a local
`whisper-server` (127.0.0.1) that holds it in memory (about 1.5–2 GB for
Medium) and is shut down when the session ends. Loading takes about a second;
recording starts right away, so nothing is lost meanwhile. On Apple Silicon,
text appears about 2 s after you stop talking with Medium; Small and Large
Turbo are faster.

## Remove

Patou settings → **Remove Patou**: stops dictation, deletes the model, logs,
settings and the shortcut, then the mod itself. whisper.cpp and sox stay
installed (`brew uninstall whisper.cpp sox`).

By hand: delete `~/.config/herdr-app/mods/patou`, `~/.local/share/patou` and
`~/.local/state/patou`, and the `mod.open:patou` line in
`~/.config/herdr-app/keys.json`.

## How it works

- `mods/patou/main.js`: the mod. Opened as its overlay (`mod.open:patou`, the
  shortcut) it is the REC window (`rec.js`); opened as a tab with
  `{view: "settings"}` it is Settings and Setup (`settings-view.js`).
  `settings.js` holds the settings (Herdr's shared mod state), the model list
  and the shortcut handling.
- `mods/patou/recorder.sh`: the Recorder, a background process started by the
  app (so macOS attributes the microphone to Herdr). `rec` writes one WAV per
  utterance, split at pauses; the local `whisper-server` transcribes each
  finished file once (typed) and the one still being recorded every half
  second (the draft). It types by attaching to the terminal (`hc attach`
  through a pseudo-terminal sized like it): `hc send` would press Enter. Enter
  in the REC window is pressed with `hc keys`, once the last words are typed.
- `download.sh`, `install-programs.sh`, `remove.sh`: the background jobs behind
  Settings.

## Developing

Link the repo's mod into Herdr instead of copying it; Herdr reloads it on
every save. Don't save while dictating: the reload disrupts a running
session.

```sh
ln -sfn "$PWD/mods/patou" ~/.config/herdr-app/mods/patou
herdr-app check ~/.config/herdr-app/mods/patou
```

Vocabulary: [GLOSSARY.md](GLOSSARY.md). Rebuild from scratch:
[RECIPE.md](RECIPE.md).

## License

MIT
