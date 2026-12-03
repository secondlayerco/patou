# Glossary

**Recording Session**
The period between the user pressing the Toggle Shortcut to start dictation and pressing it again to stop. At most one Recording Session exists at a time.
_Avoid_: recording, dictation run

**Toggle Shortcut**
The single key binding that starts a Recording Session when none is active, and stops the active one otherwise.
_Avoid_: hotkey, start/stop key

**Target Pane**
The herdr pane that was focused when the Recording Session started. All transcribed text goes there for the whole session, even if focus moves elsewhere.
_Avoid_: focused window, active window

**Utterance**
A stretch of speech bounded by silence, transcribed and delivered to the Target Pane as one piece of final text that is never revised afterwards.
_Avoid_: chunk, segment, phrase

**Flush**
On stopping, transcribing and delivering whatever speech has been captured but not yet delivered, before the Recording Session ends. Skipped when the session ends because the user sent their prompt (see Prompt Sent).

**Send**
Pressing Enter in the Recording Indicator: the Recording Session stops, a Flush runs, then Patou presses Enter in the Target Pane.

**Prompt Sent**
The moment the Target Pane's agent receives a prompt the user sent from the terminal themselves, not through Send. It ends the Recording Session immediately, without a Flush.
_Avoid_: submit, enter pressed

**Recording Indicator**
The small floating window visible during a Recording Session that tells the user recording is ongoing. It is open exactly while the Recording Session lasts: closing it stops the session.
_Avoid_: status bar, popup

**Recorder**
The background worker that listens to the microphone, turns speech into Utterances and delivers them to the Target Pane. It runs on behalf of exactly one Recording Session.

**Ducking**
Lowering the computer's sound output for the whole Recording Session, so music or videos don't drown out the user's voice, and restoring it afterwards unless the user changed it in the meantime.
_Avoid_: muting, pausing

**Model**
The Whisper speech-recognition weights used for transcription, picked from a short list Patou offers. Exactly one is installed at a time; the default is the English-only medium model.

**Setup**
Getting Patou ready to dictate the first time, from inside Herdr: checking the programs it needs are installed and downloading the Model. Dictation can't start until Setup is complete.
_Avoid_: install, onboarding
