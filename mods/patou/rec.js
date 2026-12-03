// The Recording Indicator: Patou's REC window.
// Opening it starts a Recording
// Session for the terminal focused at that moment (the Target Pane);
// closing it, by the Toggle Shortcut ("mod.open:patou") or its ✕, stops it.
// Enter in the REC window stops listening, types the remaining speech, then
// presses Enter in the Target Pane; Esc stops. When the prompt is sent from the
// terminal instead (its turn count goes up, or it starts working), the session
// ends at once, dropping speech not typed yet: it would land in the next prompt.
// The Recorder (recorder.sh) runs as a background process of the app and
// reports through a status file in its session folder.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, exec, focused, notify, props, readTextFile, run, setWindowTitle, terminals, theme } from "herdr";
import { formatKey, installedModel, openSettings, parseLines, programs, recorderEnv, shortcut, SHELL_PATH, stateDir } from "./settings.js";

const targetInfo = (address) => terminals().find((t) => t.address === address) ?? null;

const LABELS = {
  starting: "Starting…",
  loading: "Loading model…",
  listening: "Listening",
  transcribing: "Transcribing…",
  flushing: "Finishing…",
};

export class RecordingIndicator {
  constructor(cx) {
    this.started = Date.now();
    this.now = this.started;
    this.state = "starting";
    this.last = "";
    this.draft = "";
    this.closing = false;
    this.session = null;

    const f = focused();
    this.target = f?.terminal ?? null;
    this.key = null;
    // The REC window holds the keyboard so Enter and Esc reach Patou, not the terminal.
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (!this.target) {
      notify({ title: "Patou", body: "Focus a terminal, then start dictating.", level: "warning" });
      this.quit();
      return;
    }
    const info = targetInfo(this.target);
    this.startTurn = info?.turn ?? null;
    this.startStatus = info?.status ?? null;
    setWindowTitle("● REC · Herdr");
    cx.spawn(async (cx) => {
      this.key = await shortcut();
      cx.notify();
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
    const [model, progs] = await Promise.all([installedModel(), programs()]);
    if (!model || progs.packages.length || !progs.hc) {
      // Setup isn't complete: show it instead.
      openSettings();
      notify({ title: "Patou", body: "Finish setting up Patou to start dictating.", level: "info" });
      this.quit();
      return;
    }
    const session = `${stateDir()}/${this.started}`;
    await exec("mkdir", ["-p", session]);
    if (this.closing) return;
    this.session = session;
    const recorder = `${appHome()}/mods/patou/recorder.sh`;
    // Started from the app (not a herdr-core terminal) so macOS attributes the
    // microphone to Herdr.app: herdr-core runs as a background service and gets
    // silence without a permission prompt. Detached, so exec returns at once.
    // Settings go in as environment variables.
    const env = Object.entries(recorderEnv(model)).map(([k, v]) => `${k}=${v}`);
    const r = await exec("/bin/sh", [
      "-c",
      'log=$1; shift; nohup /usr/bin/env "$@" </dev/null >"$log" 2>&1 &',
      "sh",
      `${session}/recorder.log`,
      ...env,
      recorder,
      this.target,
      session,
    ]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "could not start the recorder");
    if (this.closing) await this.stop();
  }

  // The prompt was sent: the agent started a new turn, or started working.
  promptSent() {
    const info = targetInfo(this.target);
    if (!info) return false;
    if (this.startTurn != null && info.turn > this.startTurn) return true;
    return this.startStatus !== "working" && info.status === "working";
  }

  poll(cx) {
    this.now = Date.now();
    if (!this.session || this.closing || this.discard || this.sending) return cx.notify();
    if (this.promptSent()) {
      this.discard = true;
      cx.spawn(async () => {
        await exec("touch", [`${this.session}/discard`]);
        this.quit();
      });
      return;
    }
    cx.spawn(async (cx) => {
      let s;
      try {
        s = parseLines(await readTextFile(`${this.session}/status`));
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

  // Enter: stop listening, type the remaining speech, then press Enter in the target.
  async send() {
    if (!this.session || this.sending || this.closing) return;
    this.sending = true;
    this.state = "flushing";
    await this.stop();
    let s = {};
    for (let i = 0; i < 300 && s.state !== "stopped"; i++) {
      await exec("sleep", ["0.1"]);
      if (this.closing) return; // Esc while finishing: don't send
      try { s = parseLines(await readTextFile(`${this.session}/status`)); } catch {}
      if (s.state === "error" || s.state === "gone") return this.fail(s.error || "the recorder stopped");
    }
    // Never send a prompt whose last words are still missing.
    if (s.state !== "stopped") return this.fail("Transcribing took too long; press Enter in the terminal to send.");
    await exec("sleep", ["0.5"]); // let the agent take the typed text before Enter
    if (this.closing) return;
    const r = await exec("/bin/sh", ["-c", SHELL_PATH + 'hc keys "$1" enter', "sh", this.target]);
    if (r.code !== 0) return this.fail("Could not press Enter in the terminal.");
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
    if (this.session && this.target) run("pane.focus", { terminal: this.target }); // not when setup opened instead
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
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.keystroke === "enter") {
          cx.spawn(async (cx) => {
            const sent = this.send();
            cx.notify(); // show the spinner at once, not at the next poll
            await sent;
          });
        }
        else if (e.keystroke === "escape") this.quit();
        else return;
        cx.stop_propagation();
      })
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
      .child(
        this.sending
          ? svg("mods/workspace-chrome/spinner.svg").mt(3).size(12).flex_none().text_color(t.working).spin(900)
          : div().mt(4).w(10).h(10).flex_none().rounded(5).bg(t.ansi1).loop("opacity", { from: 0.35, to: 1, period: 1200 }),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            this.sending
              ? div().font_semibold().text_color(t.foreground).child("Sending…")
              : h_flex()
                  .gap(8)
                  .child(div().font_semibold().text_color(t.foreground).child("REC"))
                  .child(div().text_color(t.muted).child(time))
                  .child(div().text_color(t.dim).child(LABELS[this.state] ?? this.state)),
          )
          .when(!!this.last || !draft, (el) => el.child(div().truncate().text_color(t.dim).child(this.last ? `✓ ${this.last}` : hint)))
          .when(!!draft, (el) => el.child(div().max_h(54).overflow_hidden().text_color(t.foreground).child(draft)))
          .child(
            div()
              .pt(2)
              .text_size(11)
              .text_color(t.dim)
              .child(this.sending ? "esc cancels" : ["⏎ sends", this.key ? `esc or ${formatKey(this.key)} stops` : "esc stops"].join("  ·  ")),
          ),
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
