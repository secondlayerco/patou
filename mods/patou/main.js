// Patou: voice dictation into the focused terminal, with a local Whisper model.
//
// One mod, two views:
//   - opened as its overlay (mod.open:patou, the Toggle Shortcut): the
//     Recording Indicator, which runs a Recording Session (rec.js);
//   - opened as a tab with props {view: "settings"}: Settings and Setup
//     (settings-view.js).

import { View, div } from "gpui-kit";
import { checking, props } from "herdr";
import { RecordingIndicator } from "./rec.js";
import { SettingsPanel } from "./settings-view.js";

export default class Patou extends View {
  init(_props, cx) {
    const p = props();
    // Only the overlay records: any other copy without view "settings" stays empty.
    if (p?.view === "settings") this.panel = new SettingsPanel(cx);
    else if (p?.overlay && !checking()) this.panel = new RecordingIndicator(cx);
    else this.panel = null;
  }

  render(cx) {
    return this.panel?.render(cx) ?? div();
  }

  async close(cx) {
    await this.panel?.close?.(cx);
  }
}
