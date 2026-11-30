// Patou: voice dictation into the focused terminal.
//
// This window is the Recording Indicator. Opening it starts a Recording
// Session for the terminal focused at that moment (the Target Pane);
// closing it, by the Toggle Shortcut ("mod.open:patou") or its ✕, stops it.
// The Submit shortcut ("patou.submit") stops it and then presses Enter.
// The Recorder (recorder.sh) runs as a background process of the app and
// reports through a status file in its session folder.

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, focused, home, nextCommand, notify, props, readTextFile, setWindowTitle, theme } from "herdr";

const LABELS = {
  starting: "Starting…",
  loading: "Loading model…",
  listening: "Listening",
  transcribing: "Transcribing…",
  flushing: "Finishing…",
};

function parseStatus(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

export default class Patou extends View {
  init(_props, cx) {
    this.started = Date.now();
    this.now = this.started;
    this.state = "starting";
    this.last = "";
    this.draft = "";
    this.closing = false;
    this.session = null;
    if (checking()) return;

    this.target = focused()?.terminal ?? null;
    if (!this.target) {
      notify({ title: "Patou", body: "Focus a terminal, then start dictating.", level: "warning" });
      this.quit();
      return;
    }
    setWindowTitle("● REC · Herdr");
    // "patou.submit" (the Submit shortcut) reaches only an open indicator, so
    // with no Recording Session it does nothing.
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "submit") await this.submit();
        cx.notify();
      }
    });
    cx.spawn(async (cx) => {
      try {
        await this.start();
      } catch (e) {
        this.fail(String(e?.message ?? e));
      }
      cx.notify();
    });
    cx.timer.every(500, (cx) => this.poll(cx));
  }

  async start() {
    const session = `${home()}/.local/state/patou/${this.started}`;
    await exec("mkdir", ["-p", session]);
    if (this.closing) return;
    this.session = session;
    const recorder = `${appHome()}/mods/patou/recorder.sh`;
    // Started from the app (not a herdr-core terminal) so macOS attributes the
    // microphone to Herdr.app: herdr-core runs as a background service and gets
    // silence without a permission prompt. Detached, so exec returns at once.
    const r = await exec("/bin/sh", ["-c", 'nohup "$0" "$1" "$2" </dev/null >"$2/recorder.log" 2>&1 &', recorder, this.target, session]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "could not start the recorder");
    if (this.closing) {
      if (this.submitting) await exec("touch", [`${session}/submit`]);
      await this.stop();
    }
  }

  // Stop, and have the Recorder press Enter after the last words are typed.
  async submit() {
    if (this.closing) return;
    this.submitting = true;
    if (this.session) await exec("touch", [`${this.session}/submit`]);
    this.quit();
  }

  poll(cx) {
    this.now = Date.now();
    if (!this.session || this.closing) return cx.notify();
    cx.spawn(async (cx) => {
      let s;
      try {
        s = parseStatus(await readTextFile(`${this.session}/status`));
      } catch {
        return cx.notify(); // not written yet
      }
      this.state = s.state ?? this.state;
      this.last = s.last ?? this.last;
      this.draft = s.draft ?? "";
      if (this.state === "error") this.fail(s.error || "the recorder stopped");
      else if (this.state === "gone") this.fail("The target terminal closed; dictation stopped.");
      cx.notify();
    });
  }

  fail(message) {
    if (this.closing) return;
    notify({ title: "Patou", body: message, level: "error" });
    this.quit();
  }

  quit() {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  async stop() {
    if (this.session) await exec("touch", [`${this.session}/stop`]);
  }

  async close(_cx) {
    this.closing = true;
    setWindowTitle(null);
    await this.stop();
  }

  render(cx) {
    const t = theme();
    const secs = Math.floor((this.now - this.started) / 1000);
    const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    const hint = this.target ? `Speak, text goes to ${this.target}` : "";
    // The draft can grow long; keep its end, which is what's being said now.
    const draft = this.draft.length > 160 ? `…${this.draft.slice(-160)}` : this.draft;
    return h_flex()
      .id("root")
      .w(420)
      .gap(10)
      .px(12)
      .py(8)
      .items_start()
      .rounded(10)
      .border_1()
      .border_color(t.border)
      .bg(t.popover)
      .text_size(12)
      .child(div().mt(4).w(10).h(10).flex_none().rounded(5).bg(t.ansi1).loop("opacity", { from: 0.35, to: 1, period: 1200 }))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            h_flex()
              .gap(8)
              .child(div().font_semibold().text_color(t.foreground).child("REC"))
              .child(div().text_color(t.muted).child(time))
              .child(div().text_color(t.dim).child(LABELS[this.state] ?? this.state)),
          )
          .when(!!this.last || !draft, (el) => el.child(div().truncate().text_color(t.dim).child(this.last ? `✓ ${this.last}` : hint)))
          .when(!!draft, (el) => el.child(div().max_h(54).overflow_hidden().text_color(t.foreground).child(draft))),
      )
      .child(
        div()
          .id("close")
          .px(6)
          .py(2)
          .rounded(4)
          .cursor_pointer()
          .text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.quit();
          })
          .child("✕"),
      );
  }
}
