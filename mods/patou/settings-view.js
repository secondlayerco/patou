// Patou's Settings tab, also its Setup: the Model (download, switch,
// remove), the language for multilingual Models, and how dictation behaves.
// Changes apply from the next Recording Session.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { appHome, exec, theme } from "herdr";
import {
  LANGUAGES,
  MODEL_BASE_URL,
  MODELS,
  downloadStatus,
  installedModel,
  modelPath,
  modelsDir,
  saveSettings,
  sessionRunning,
  settings,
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
      if (!this.downloading() && this.ticks % 5) return;
      cx.spawn(async (cx) => {
        await this.refresh();
        cx.notify();
      });
    });
  }

  async refresh() {
    [this.installed, this.download, this.running] = await Promise.all([installedModel(), downloadStatus(), sessionRunning()]);
  }

  downloading() {
    return !!this.download?.alive && (this.download.state === "downloading" || this.download.state === "verifying");
  }

  async startDownload(id, cx) {
    if (this.downloading()) return;
    const m = MODELS[id];
    this.message = null;
    this.download = { model: id, state: "downloading", alive: true, received: 0 };
    cx.notify();
    const script = `${appHome()}/mods/patou/download.sh`;
    const r = await exec("/bin/sh", ["-c", 'nohup "$0" "$@" </dev/null >/dev/null 2>&1 &', script, id, MODEL_BASE_URL + m.file, m.sha256, modelPath(id)]);
    if (r.code !== 0) this.message = r.stderr.trim() || "Could not start the download.";
    await this.refresh();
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

  button(id, label, onClick, { primary = false, disabled = false } = {}) {
    const t = theme();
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
      .when(!disabled, (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx)))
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
        .child(this.button(`cancel-${id}`, "Cancel", (cx) => this.cancelDownload(cx)));
    } else if (installed) {
      right = h_flex()
        .gap(8)
        .items_center()
        .child(div().text_size(12).text_color(t.ansi2).child("✓ In use"))
        .child(
          this.button(`remove-${id}`, this.confirmRemove ? "Click again to remove" : "Remove", (cx) => {
            if (this.confirmRemove) return this.remove(id, cx);
            this.confirmRemove = true;
            cx.notify();
          }),
        );
    } else {
      right = this.button(`get-${id}`, failed ? "Try again" : this.installed ? "Download and use" : "Download", (cx) => this.startDownload(id, cx), {
        primary: !this.installed && id === "medium.en",
        disabled: busy,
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
          .when(this.installed === null && !this.downloading(), (el) =>
            el.child(
              div()
                .px(12)
                .py(10)
                .rounded(8)
                .bg(t.blocked + "14")
                .border_1()
                .border_color(t.blocked + "40")
                .text_size(12.5)
                .text_color(t.foreground)
                .child("Download a speech model to start dictating. Medium is a good first choice."),
            ),
          )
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
          .child(div().text_size(12).text_color(t.dim).child(this.running ? "Dictation is on: changes apply from the next time you start it." : "Changes apply from the next time you start dictating.")),
      );
  }
}
