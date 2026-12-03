// Patou's Settings tab, also its Setup: the programs it needs (installed
// with Homebrew), the Model (download, switch, remove), a microphone test,
// the language for multilingual Models, and how dictation behaves.
// Changes apply from the next Recording Session.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, exec, notify, readTextFile, theme } from "herdr";
import {
  LANGUAGES,
  MODEL_BASE_URL,
  MODELS,
  SHELL_PATH,
  brewStatus,
  downloadStatus,
  formatKey,
  keyUsers,
  rejectKey,
  setShortcut,
  shortcut,
  installedModel,
  modelPath,
  dataDir,
  modelsDir,
  programs,
  removePatou,
  saveSettings,
  sessionRunning,
  settings,
  stateDir,
} from "./settings.js";

const SPINNER = "mods/workspace-chrome/spinner.svg";
const BAR = 220; // progress bar width, px

const size = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);

const SOUND = [
  [100, "Unchanged"],
  [50, "50%"],
  [25, "25%"],
  [10, "10%"],
];
const PAUSES = [
  [0.6, "0.6 s"],
  [0.8, "0.8 s"],
  [1.2, "1.2 s"],
];
const ROOM_CHOICES = [
  ["quiet", "Quiet"],
  ["noisy", "Noisy"],
];

export class SettingsPanel {
  constructor(cx) {
    this.installed = undefined; // undefined: not checked yet
    this.download = null;
    this.running = false;
    this.confirmRemove = false;
    this.message = null;
    this.ticks = 0;
    this.programs = null; // {packages, hc, brew}
    this.brew = null; // {running, exit, log}
    this.mic = null; // {state: "recording" | "ok" | "quiet" | "silent" | "error", until, error}
    this.key = undefined; // the Toggle Shortcut, null if unbound
    this.capturing = false;
    this.pendingKey = null; // {key, users}: a key used elsewhere, waiting for confirmation
    this.keyNote = null; // {error | ok: text}
    this.focus = cx.focus_handle();
    this.confirmUninstall = false;
    this.version = null;
    cx.spawn(async (cx) => {
      try {
        this.version = JSON.parse(await readTextFile(`${appHome()}/mods/patou/mod.json`)).version ?? null;
        cx.notify();
      } catch {}
    });
    this.uninstalling = false;

    const lang = settings().language;
    this.otherLanguage = !LANGUAGES.some(([code]) => code === lang);
    this.languageInput = InputState.new({ placeholder: "2-letter code, e.g. ko" });
    if (this.otherLanguage) this.languageInput.set_value(lang);
    this.languageInput.on("change", (_e, cx) => {
      const code = this.languageInput.value().trim().toLowerCase();
      if (/^[a-z]{2,3}$/.test(code)) saveSettings({ language: code });
      cx.notify();
    });

    cx.spawn(async (cx) => {
      await this.refresh();
      cx.notify();
    });
    // Every second while downloading, else every 5 s (a session may start or end).
    cx.timer.every(1000, (cx) => {
      this.ticks++;
      if (this.mic?.state === "recording") cx.notify(); // countdown
      if (!this.downloading() && !this.brew?.running && this.ticks % 5) return;
      cx.spawn(async (cx) => {
        await this.refresh();
        cx.notify();
      });
    });
  }

  async refresh() {
    [this.installed, this.download, this.running, this.programs, this.brew] = await Promise.all([
      installedModel(),
      downloadStatus(),
      sessionRunning(),
      programs(),
      brewStatus(),
    ]);
    if (!this.capturing && !this.pendingKey) this.key = await shortcut();
  }

  async installPrograms(cx) {
    if (this.brew?.running || !this.programs?.packages.length) return;
    this.brew = { running: true, exit: null, log: "" };
    cx.notify();
    const script = `${appHome()}/mods/patou/install-programs.sh`;
    await exec("/bin/sh", ["-c", 'nohup "$0" "$@" </dev/null >/dev/null 2>&1 &', script, dataDir(), ...this.programs.packages]);
    await this.refresh();
    cx.notify();
  }

  // Records 3 s from the system's input device, started by the app so macOS
  // asks for (and checks) Herdr's microphone permission, and measures the
  // loudest sound.
  async testMic(cx) {
    if (this.mic?.state === "recording") return;
    this.mic = { state: "recording", until: Date.now() + 3000 };
    cx.notify();
    const file = `${stateDir()}/mic-test.wav`;
    const r = await exec(
      "/bin/sh",
      ["-c", SHELL_PATH + 'mkdir -p "$(dirname "$1")" && rec -q -c 1 -r 16000 "$1" trim 0 3 && sox "$1" -n stat 2>&1 | sed -n "s/^Maximum amplitude: *//p"; s=$?; rm -f "$1"; exit $s', "sh", file],
      { timeout: 60000 },
    ).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
    const peak = Number(r.stdout.trim());
    if (r.code !== 0 || !r.stdout.trim()) this.mic = { state: "error", error: r.stderr.trim() || "The recording failed." };
    else if (peak < 0.001) this.mic = { state: "silent" };
    else if (peak < 0.02) this.mic = { state: "quiet" };
    else {
      this.mic = { state: "ok" };
      saveSettings({ micOk: true });
    }
    cx.notify();
  }

  startCapture(cx) {
    this.capturing = true;
    this.pendingKey = null;
    this.keyNote = null;
    this.focus.focus();
    cx.notify();
  }

  onKey(e, cx) {
    if (!this.capturing) return;
    cx.stop_propagation();
    if (e.keystroke === "escape") {
      this.capturing = false;
      this.keyNote = null;
      return cx.notify();
    }
    const why = rejectKey(e.keystroke);
    if (why === "incomplete") return;
    if (why) {
      this.keyNote = { error: `${formatKey(e.keystroke)}: ${why}` };
      return cx.notify();
    }
    const key = e.keystroke;
    this.capturing = false;
    cx.spawn(async (cx) => {
      try {
        const users = key === this.key ? [] : await keyUsers(key);
        if (users.length) this.pendingKey = { key, users };
        else await this.applyKey(key);
      } catch (err) {
        this.keyNote = { error: String(err?.message ?? err) };
      }
      cx.notify();
    });
    cx.notify();
  }

  async applyKey(key) {
    this.pendingKey = null;
    if (key === this.key) {
      this.keyNote = null;
      return;
    }
    await setShortcut(key);
    this.key = await shortcut();
    this.keyNote = { ok: `Dictation now starts and stops with ${formatKey(this.key)}.` };
  }

  shortcutBody() {
    const t = theme();
    const pill = (text, active) =>
      div()
        .px(10)
        .py(4)
        .rounded(6)
        .border_1()
        .border_color(active ? t.accent : t.border)
        .bg(t.raised)
        .text_size(13)
        .text_color(t.foreground)
        .child(text);
    let row;
    if (this.capturing) {
      row = h_flex()
        .gap(8)
        .items_center()
        .child(pill("Press the new shortcut…", true))
        .child(this.button("key-cancel", "Cancel", (cx) => {
          this.capturing = false;
          this.keyNote = null;
          cx.notify();
        }));
    } else if (this.pendingKey) {
      const { key, users } = this.pendingKey;
      const uses = users.map(([section, action]) => `${action}${section === "global" ? "" : ` (${section})`}`).join(", ");
      row = v_flex()
        .gap(6)
        .child(div().text_size(12).text_color(t.foreground).child(`${formatKey(key)} is already used for ${uses}. Use it for Patou instead?`))
        .child(
          h_flex()
            .gap(8)
            .child(this.button("key-replace", `Use ${formatKey(key)}`, (cx) => {
              cx.spawn(async (cx) => {
                try {
                  await this.applyKey(key);
                } catch (err) {
                  this.keyNote = { error: String(err?.message ?? err) };
                }
                cx.notify();
              });
            }, { primary: true }))
            .child(this.button("key-keep", "Cancel", (cx) => {
              this.pendingKey = null;
              cx.notify();
            })),
        );
    } else {
      row = h_flex()
        .gap(8)
        .items_center()
        .child(pill(this.key === undefined ? "…" : this.key ? formatKey(this.key) : "None", false))
        .child(this.button("key-change", this.key ? "Change" : "Choose a shortcut", (cx) => this.startCapture(cx)));
    }
    return v_flex()
      .gap(6)
      .child(row)
      .when(!!this.keyNote?.error, (el) => el.child(div().text_size(12).text_color(t.ansi1).child(this.keyNote.error)))
      .when(!!this.keyNote?.ok, (el) => el.child(div().text_size(12).text_color(t.ansi2).child(this.keyNote.ok)));
  }

  removeBody() {
    const t = theme();
    if (this.uninstalling) return div().text_size(12).text_color(t.muted).child("Removing Patou…");
    if (!this.confirmUninstall)
      return h_flex().child(this.button("uninstall", "Remove Patou…", (cx) => {
        this.confirmUninstall = true;
        cx.notify();
      }));
    const model = this.installed ? ` (${MODELS[this.installed].title}, ${size(MODELS[this.installed].bytes)})` : "";
    return v_flex()
      .gap(8)
      .child(
        div()
          .text_size(12)
          .text_color(t.foreground)
          .child(`This stops dictation, deletes the speech model${model}, logs, settings and the shortcut, then removes the mod from Herdr. whisper.cpp and sox stay installed (brew uninstall whisper.cpp sox removes them).`),
      )
      .child(
        h_flex()
          .gap(8)
          .child(
            div()
              .id("uninstall-yes")
              .px(10)
              .py(4)
              .rounded(6)
              .text_size(12)
              .bg(t.ansi1)
              .text_color(t.background)
              .cursor_pointer()
              .on_click((_e, cx) => {
                this.uninstalling = true;
                cx.notify();
                cx.spawn(async (cx) => {
                  try {
                    await removePatou();
                    notify({ title: "Patou removed", body: "whisper.cpp and sox are still installed: brew uninstall whisper.cpp sox", level: "info" });
                  } catch (err) {
                    this.uninstalling = false;
                    this.message = String(err?.message ?? err);
                  }
                  cx.notify();
                });
              })
              .child("Remove Patou"),
          )
          .child(this.button("uninstall-no", "Cancel", (cx) => {
            this.confirmUninstall = false;
            cx.notify();
          })),
      );
  }

  openMicPrivacy() {
    exec("open", ["x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"]);
  }

  downloading() {
    return !!this.download?.alive && (this.download.state === "downloading" || this.download.state === "verifying");
  }

  async startDownload(id, cx) {
    if (this.downloading()) return;
    const m = MODELS[id];
    const before = this.download?.pid; // the status file still describes the previous download
    this.message = null;
    this.download = { model: id, state: "downloading", alive: true, received: 0 };
    cx.notify();
    const script = `${appHome()}/mods/patou/download.sh`;
    const r = await exec("/bin/sh", ["-c", 'nohup "$0" "$@" </dev/null >/dev/null 2>&1 &', script, id, MODEL_BASE_URL + m.file, m.sha256, modelPath(id)]);
    if (r.code !== 0) this.message = r.stderr.trim() || "Could not start the download.";
    await this.refresh();
    // Wait for download.sh to write its own status: the previous one would bring the button back.
    for (let i = 0; i < 50 && r.code === 0 && (!this.download || this.download.pid === before); i++) {
      await exec("sleep", ["0.1"]);
      await this.refresh();
    }
    cx.notify();
  }

  async cancelDownload(cx) {
    if (this.download?.pid) await exec("kill", ["-TERM", this.download.pid]);
    await this.refresh();
    cx.notify();
  }

  async remove(id, cx) {
    this.confirmRemove = false;
    if (await sessionRunning()) {
      this.message = "Stop dictating first, then remove the model.";
    } else {
      await exec("rm", ["-f", modelPath(id), `${modelsDir()}/current`]);
      this.message = null;
    }
    await this.refresh();
    cx.notify();
  }

  close() {}

  // --- Rendering ------------------------------------------------------------

  // work: onClick is async; the button shows a spinner from the click until it is done.
  button(id, label, onClick, { primary = false, disabled = false, work = false } = {}) {
    const t = theme();
    if (this.clicked === id) {
      return h_flex().id(id).px(10).py(4).gap(6).items_center().rounded(6).text_size(12).flex_none().bg(t.raised).text_color(t.dim)
        .child(svg(SPINNER).size(12).text_color(t.working).spin(900))
        .child(label);
    }
    const click = !work
      ? onClick
      : (cx) => {
          this.clicked = id;
          cx.notify();
          cx.spawn(async (cx) => {
            try {
              await onClick(cx);
            } finally {
              this.clicked = null;
              cx.notify();
            }
          });
        };
    return div()
      .id(id)
      .px(10)
      .py(4)
      .rounded(6)
      .text_size(12)
      .flex_none()
      .when(primary && !disabled, (el) => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary && !disabled, (el) => el.bg(t.raised).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .when(disabled, (el) => el.bg(t.raised).text_color(t.dim))
      .when(!disabled, (el) => el.cursor_pointer().on_click((_e, cx) => click(cx)))
      .child(label);
  }

  choices(id, options, value, onPick) {
    const t = theme();
    return h_flex()
      .flex_wrap()
      .gap(6)
      .children(
        options.map(([v, label]) =>
          div()
            .id(`${id}-${v}`)
            .px(10)
            .py(4)
            .rounded(6)
            .text_size(12)
            .border_1()
            .cursor_pointer()
            .when(v === value, (el) => el.border_color(t.accent).bg(t.accent + "22").text_color(t.foreground))
            .when(v !== value, (el) => el.border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover)))
            .on_click((_e, cx) => {
              onPick(v);
              cx.notify();
            })
            .child(label),
        ),
      );
  }

  section(title, note, body) {
    const t = theme();
    return v_flex()
      .gap(8)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(title))
      .when(!!note, (el) => el.child(div().text_size(12).text_color(t.dim).child(note)))
      .child(body);
  }

  modelRow(id) {
    const t = theme();
    const m = MODELS[id];
    const installed = this.installed === id;
    const busy = this.downloading();
    const mine = this.download?.model === id;
    const failed = mine && this.download.state === "error";

    let right;
    if (mine && busy) {
      const verifying = this.download.state === "verifying";
      const frac = Math.min(1, this.download.received / m.bytes);
      right = h_flex()
        .gap(8)
        .items_center()
        .child(
          verifying
            ? h_flex().gap(6).items_center().text_size(12).text_color(t.muted).child(svg(SPINNER).size(12).text_color(t.working).spin(900)).child("Checking…")
            : h_flex()
                .gap(8)
                .items_center()
                .child(div().w(BAR).h(6).rounded(3).bg(t.raised).child(div().h_full().rounded(3).bg(t.accent).w(Math.round(BAR * frac))))
                .child(div().w(36).text_size(12).text_color(t.muted).child(`${Math.floor(frac * 100)}%`)),
        )
        .child(this.button(`cancel-${id}`, "Cancel", (cx) => this.cancelDownload(cx), { work: true }));
    } else if (installed) {
      right = h_flex()
        .gap(8)
        .items_center()
        .child(div().text_size(12).text_color(t.ansi2).child("✓ In use"))
        .child(
          this.button(
            `remove-${id}`,
            this.confirmRemove ? "Click again to remove" : "Remove",
            (cx) => {
              if (this.confirmRemove) return this.remove(id, cx);
              this.confirmRemove = true;
            },
            { work: true },
          ),
        );
    } else {
      right = this.button(`get-${id}`, failed ? "Try again" : this.installed ? "Download and use" : "Download", (cx) => this.startDownload(id, cx), {
        primary: !this.installed && id === "medium.en",
        disabled: busy,
        work: true,
      });
    }

    return v_flex()
      .gap(4)
      .px(12)
      .py(10)
      .rounded(8)
      .border_1()
      .border_color(installed ? t.accent : t.border)
      .child(
        h_flex()
          .gap(12)
          .items_center()
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(2)
              .child(
                h_flex()
                  .gap(8)
                  .child(div().text_size(13).text_color(t.foreground).child(m.title))
                  .child(div().text_size(12).text_color(t.dim).child(size(m.bytes))),
              )
              .child(div().text_size(12).text_color(t.muted).child(m.about)),
          )
          .child(right),
      )
      .when(failed, (el) => el.child(div().text_size(12).text_color(t.ansi1).child(this.download.error)));
  }

  setupComplete() {
    return !!this.programs && !this.programs.packages.length && this.programs.hc && !!this.installed && !!settings().micOk;
  }

  step(done, title, body) {
    const t = theme();
    return h_flex()
      .gap(10)
      .items_start()
      .child(div().w(16).flex_none().text_size(13).text_color(done ? t.ansi2 : t.dim).child(done ? "✓" : "○"))
      .child(v_flex().flex_1().min_w(0).gap(6).child(div().text_size(13).text_color(t.foreground).child(title)).when(!!body, (el) => el.child(body)));
  }

  programsBody() {
    const t = theme();
    const p = this.programs;
    if (!p) return div().text_size(12).text_color(t.dim).child("Checking…");
    if (!p.hc) return div().text_size(12).text_color(t.ansi1).child("Herdr's hc command wasn't found. Reinstall Herdr, then reopen this tab.");
    if (!p.packages.length) return null;
    const command = `brew install ${p.packages.join(" ")}`;
    const note = div().text_size(12).text_color(t.muted).child(`Patou needs ${p.packages.join(" and ")}: they record and transcribe your voice.`);
    if (!p.brew)
      return v_flex()
        .gap(6)
        .child(note)
        .child(div().text_size(12).text_color(t.muted).child("Install Homebrew first, then come back here."))
        .child(this.button("open-brew", "Open brew.sh", () => exec("open", ["https://brew.sh"])));
    const failed = this.brew && !this.brew.running && this.brew.exit !== null && this.brew.exit !== 0;
    return v_flex()
      .gap(6)
      .child(note)
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(
            this.brew?.running
              ? h_flex().gap(6).items_center().text_size(12).text_color(t.muted).child(svg(SPINNER).size(12).text_color(t.working).spin(900)).child("Installing… this can take a few minutes.")
              : this.button("brew", failed ? "Try again" : "Install with Homebrew", (cx) => this.installPrograms(cx), { primary: true, work: true }),
          )
          .child(div().text_size(12).text_color(t.dim).child(`or run: ${command}`)),
      )
      .when(failed, (el) => el.child(div().text_size(12).text_color(t.ansi1).child(`Homebrew failed: ${this.brew.log || `exit ${this.brew.exit}`}`)));
  }

  micBody() {
    const t = theme();
    const m = this.mic;
    const ready = !!this.programs && !this.programs.packages.length;
    const row = h_flex()
      .gap(8)
      .items_center()
      .child(
        m?.state === "recording"
          ? h_flex()
              .gap(6)
              .items_center()
              .text_size(12)
              .text_color(t.foreground)
              .child(div().w(8).h(8).rounded(4).bg(t.ansi1))
              .child(`Say something… ${Math.max(1, Math.ceil((m.until - Date.now()) / 1000))}`)
          : this.button("mic-test", m ? "Test again" : "Test microphone", (cx) => this.testMic(cx), { disabled: !ready, work: true }),
      );
    const say = (color, text) => div().text_size(12).text_color(color).child(text);
    let result = null;
    if (!ready) result = say(t.dim, "Install the programs above first.");
    else if (m?.state === "ok") result = say(t.ansi2, "Your voice came through. You're ready to dictate.");
    else if (m?.state === "quiet") result = say(t.blocked, "Very quiet. Check the input device in System Settings → Sound → Input, or speak closer.");
    else if (m?.state === "error") result = say(t.ansi1, m.error);
    else if (m?.state === "silent")
      result = v_flex()
        .gap(6)
        .child(say(t.ansi1, "Only silence came through. Herdr probably isn't allowed to use the microphone: turn on Herdr in System Settings → Privacy & Security → Microphone, quit and reopen Herdr, then test again."))
        .child(this.button("mic-privacy", "Open Microphone settings", () => this.openMicPrivacy()));
    else if (!m) result = say(t.dim, "Records 3 seconds. The first time, macOS asks to let Herdr use the microphone.");
    return v_flex().gap(6).child(row).when(!!result, (el) => el.child(result));
  }

  setupCard() {
    const t = theme();
    const p = this.programs;
    return v_flex()
      .gap(12)
      .px(14)
      .py(12)
      .rounded(8)
      .bg(t.blocked + "14")
      .border_1()
      .border_color(t.blocked + "40")
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child("Setup"))
      .child(this.step(!!p && p.hc && !p.packages.length, "Programs", this.programsBody()))
      .child(
        this.step(
          !!this.installed,
          "Speech model",
          this.installed ? null : div().text_size(12).text_color(t.muted).child(this.downloading() ? "Downloading, see below." : "Download one below. Medium is a good first choice."),
        ),
      )
      .child(this.step(!!settings().micOk, "Microphone", settings().micOk ? null : this.micBody()));
  }

  render(cx) {
    const t = theme();
    const s = settings();
    const multilingual = this.installed && !MODELS[this.installed].english;

    const language = v_flex()
      .gap(8)
      .child(
        this.choices("lang", [...LANGUAGES, ["other", "Other…"]], this.otherLanguage ? "other" : s.language, (v) => {
          this.otherLanguage = v === "other";
          if (!this.otherLanguage) saveSettings({ language: v });
          else this.languageInput.focus();
        }),
      )
      .when(this.otherLanguage, (el) =>
        el.child(
          Input.new(this.languageInput)
            .w(220)
            .h(30)
            .px(10)
            .rounded(6)
            .border_1()
            .border_color(t.input)
            .bg(t.background)
            .text_size(12)
            .text_color(t.foreground),
        ),
      );

    return v_flex()
      .id("patou-settings")
      .track_focus(this.focus)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .size_full()
      .bg(t.background)
      .overflow_y_scrollbar()
      .child(
        v_flex()
          .w_full()
          .max_w(640)
          .p(24)
          .gap(24)
          .child(
            v_flex()
              .gap(4)
              .child(div().text_size(18).font_semibold().text_color(t.foreground).child("Patou"))
              .child(div().text_size(12.5).text_color(t.muted).child("Voice dictation into the focused terminal, with a Whisper model that runs on this Mac.")),
          )
          .when(this.installed !== undefined && !this.setupComplete(), (el) => el.child(this.setupCard()))
          .when(!!this.message, (el) => el.child(div().text_size(12.5).text_color(t.ansi1).child(this.message)))
          .child(
            this.section(
              "Speech model",
              "One model is kept on disk, in ~/.local/share/patou. Switching downloads the new one, then deletes the old one.",
              this.installed === undefined
                ? div().text_size(12).text_color(t.dim).child("Checking…")
                : v_flex().gap(8).children(Object.keys(MODELS).map((id) => this.modelRow(id))),
            ),
          )
          .child(
            this.section(
              "Shortcut",
              "Starts and stops dictation from anywhere in Herdr. Changing it edits Herdr's keys.json (a backup is kept next to it).",
              this.shortcutBody(),
            ),
          )
          .when(multilingual, (el) => el.child(this.section("Language", "A fixed language is more accurate than auto-detect.", language)))
          .child(
            this.section(
              "Sound while dictating",
              "Music and videos are lowered while you talk, then restored.",
              this.choices("duck", SOUND, s.duck, (v) => saveSettings({ duck: v })),
            ),
          )
          .child(
            this.section(
              "Pause before typing",
              "How long you stay silent before what you said is typed. Shorter is faster, but may cut sentences.",
              this.choices("pause", PAUSES, s.pause, (v) => saveSettings({ pause: v })),
            ),
          )
          .child(
            this.section(
              "Room",
              "Choose Noisy if background sound keeps getting typed, or dictation never pauses.",
              this.choices("room", ROOM_CHOICES, s.room, (v) => saveSettings({ room: v })),
            ),
          )
          .when(!!settings().micOk, (el) => el.child(this.section("Microphone", "Patou uses the input device chosen in System Settings → Sound.", this.micBody())))
          .child(div().text_size(12).text_color(t.dim).child(this.running ? "Dictation is on: changes apply from the next time you start it." : "Changes apply from the next time you start dictating."))
          .child(this.section("Remove", null, this.removeBody()))
          .when(!!this.version, (el) => el.child(div().text_size(11).text_color(t.dim).child(`Patou ${this.version}`))),
      );
  }
}
