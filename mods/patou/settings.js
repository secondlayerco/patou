// Patou's settings and the Models it offers.
//
// Settings live in Herdr's mod state (shared("patou.settings")), so every
// copy of the mod (the REC window, the Settings tab) sees the same values.
// The Recorder gets them as environment variables when a session starts.
//
// Which Model is installed is kept on disk, next to the Models
// (~/.local/share/patou/models/current), because download.sh switches it
// even when no Settings tab is open.

import { appHome, exec, home, panes, readTextFile, run, setShared, shared, writeTextFile } from "herdr";

const KEY = "patou.settings";

// One Model is installed at a time. English-only models ignore `language`.
// sha256 and bytes are Hugging Face's for each file.
export const MODELS = {
  "small.en": {
    title: "Small",
    file: "ggml-small.en.bin",
    bytes: 487614201,
    about: "English. Fastest, decent accuracy.",
    english: true,
    sha256: "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d",
  },
  "medium.en": {
    title: "Medium",
    file: "ggml-medium.en.bin",
    bytes: 1533774781,
    about: "English. Most accurate, the default.",
    english: true,
    sha256: "cc37e93478338ec7700281a7ac30a10128929eb8f427dda2e865faa8f6da4356",
  },
  "large-v3-turbo": {
    title: "Large Turbo",
    file: "ggml-large-v3-turbo-q5_0.bin",
    bytes: 574041195,
    about: "99 languages. Fast and accurate.",
    english: false,
    sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
  },
};
export const DEFAULT_MODEL = "medium.en";
export const MODEL_BASE_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";

export const LANGUAGES = [
  ["auto", "Auto-detect"],
  ["en", "English"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["de", "German"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["nl", "Dutch"],
  ["ja", "Japanese"],
  ["zh", "Chinese"],
];

export const ROOMS = { quiet: "1%", noisy: "3%" }; // silence level

const DEFAULTS = {
  language: "auto", // multilingual Models only: "auto" or a 2-letter code
  duck: 10, // sound while dictating, % of its level (100: unchanged)
  pause: 0.8, // seconds of silence that end an Utterance
  room: "quiet",
};

export function settings() {
  const saved = shared(KEY);
  return { ...DEFAULTS, ...(saved && typeof saved === "object" ? saved : {}) };
}

export function saveSettings(patch) {
  setShared(KEY, { ...settings(), ...patch });
}

// Where Homebrew and Herdr put programs: apps started from Finder don't have them on PATH.
export const SHELL_PATH = 'export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"; ';

// What Setup needs: {packages: Homebrew formulas missing, hc, brew}.
export async function programs() {
  const r = await exec("/bin/sh", ["-c", SHELL_PATH + 'for p in whisper-server rec hc brew; do command -v "$p" >/dev/null && echo "$p"; done']);
  const found = new Set(r.stdout.split("\n"));
  return {
    packages: [!found.has("whisper-server") && "whisper.cpp", !found.has("rec") && "sox"].filter(Boolean),
    hc: found.has("hc"),
    brew: found.has("brew"),
  };
}

// A Homebrew install started from Setup: {running, exit, log} or null.
export async function brewStatus() {
  const r = await exec("/bin/sh", [
    "-c",
    'cd "$1" 2>/dev/null || exit 0; [ -f brew.pid ] && kill -0 "$(cat brew.pid)" 2>/dev/null && echo running; [ -f brew.exit ] && echo "exit=$(cat brew.exit)"; [ -f brew.log ] && { echo ---; tail -n 4 brew.log; }',
    "sh",
    dataDir(),
  ]);
  if (!r.stdout.trim()) return null;
  const [head, log = ""] = r.stdout.split("---\n");
  const exit = head.match(/exit=(\d+)/);
  return { running: head.includes("running"), exit: exit ? Number(exit[1]) : null, log: log.trim() };
}

export const dataDir = () => `${home()}/.local/share/patou`;
export const modelsDir = () => `${dataDir()}/models`;
export const stateDir = () => `${home()}/.local/state/patou`;
export const downloadStatusPath = () => `${dataDir()}/download`;
export const modelPath = (id) => `${modelsDir()}/${MODELS[id].file}`;

// The installed Model's id, or null. `current` names it; without one (an
// install from before it existed), the first Model file found counts.
export async function installedModel() {
  const r = await exec("/bin/sh", ["-c", 'cd "$1" 2>/dev/null || exit 0; cat current 2>/dev/null; echo; echo ---; ls', "sh", modelsDir()]);
  const [head, list] = r.stdout.split("---");
  const files = new Set((list ?? "").split("\n").filter(Boolean));
  const current = head.trim();
  if (MODELS[current] && files.has(MODELS[current].file)) return current;
  return Object.keys(MODELS).find((id) => files.has(MODELS[id].file)) ?? null;
}

// A Recording Session is running (its whisper-server holds a Model).
export async function sessionRunning() {
  const r = await exec("pgrep", ["-f", `whisper-server -m ${modelsDir()}/`]);
  return r.code === 0;
}

export function parseLines(text) {
  const out = {};
  for (const line of (text ?? "").split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

// The download in progress or last finished: {model, pid, state, error,
// alive, received} or null. state: downloading, verifying, done, error.
export async function downloadStatus() {
  let text;
  try {
    text = await readTextFile(downloadStatusPath());
  } catch {
    return null;
  }
  if (!text) return null;
  const s = parseLines(text);
  if (!MODELS[s.model]) return null;
  const r = await exec("/bin/sh", ["-c", 'kill -0 "$1" 2>/dev/null && echo alive; stat -f %z "$2" 2>/dev/null || echo 0', "sh", s.pid || "0", `${modelPath(s.model)}.part`]);
  const lines = r.stdout.trim().split("\n");
  s.alive = lines[0] === "alive";
  s.received = Number(lines[lines.length - 1]) || 0;
  if (!s.alive && (s.state === "downloading" || s.state === "verifying")) {
    s.state = "error";
    s.error ||= "The download stopped.";
  }
  return s;
}

// The Recorder's environment for a session with this Model.
export function recorderEnv(model, s = settings()) {
  return {
    PATOU_MODEL: modelPath(model),
    PATOU_LANGUAGE: MODELS[model].english ? "en" : s.language || "auto",
    PATOU_DUCK: String(s.duck),
    PATOU_PAUSE_SECONDS: String(s.pause),
    PATOU_SILENCE_LEVEL: ROOMS[s.room] ?? ROOMS.quiet,
  };
}

// Shows the Settings tab, opening it if needed.
export function openSettings() {
  const open = panes().find((p) => p.mod === "patou");
  if (open) run("tab.select", { id: open.tab });
  else run("tab.new", { name: "Patou", mod: "patou", props: { view: "settings" } });
}

// --- The Toggle Shortcut (Herdr's keys.json) --------------------------------

const ACTION = "mod.open:patou";
const keysPath = () => `${appHome()}/keys.json`;
const isPatou = (action) =>
  action === ACTION || (action && typeof action === "object" && action.command === "mod.open" && action.args?.name === "patou");

async function readKeys() {
  const text = await readTextFile(keysPath()).catch(() => null);
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("Herdr's keys.json isn't valid JSON; fix it first.");
    }
  }
  return { text, data };
}

// The key bound to Patou, preferring the global section, or null.
export async function shortcut() {
  const { data } = await readKeys().catch(() => ({ data: {} }));
  let found = null;
  for (const [section, keys] of Object.entries(data)) {
    if (!keys || typeof keys !== "object") continue;
    for (const [key, action] of Object.entries(keys)) {
      if (isPatou(action) && (!found || section === "global")) found = key;
    }
  }
  return found;
}

const SYMBOLS = { cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧", enter: "⏎", escape: "Esc", space: "Space", backspace: "⌫", tab: "⇥", up: "↑", down: "↓", left: "←", right: "→" };
const MODIFIERS = ["cmd", "ctrl", "alt", "shift", "fn", "function", "platform", "super", "win"];

// "alt-/" → "⌥/", "cmd-shift-d" → "⇧⌘D" (macOS order: ⌃⌥⇧⌘).
export function formatKey(key) {
  if (!key) return "";
  const parts = key.split("-");
  // A trailing "-" means the key itself is "-" ("alt--").
  const last = key.endsWith("--") ? "-" : parts[parts.length - 1];
  const mods = new Set(key.endsWith("--") ? parts.slice(0, -2) : parts.slice(0, -1));
  const order = ["ctrl", "alt", "shift", "cmd"].filter((m) => mods.has(m)).map((m) => SYMBOLS[m]);
  return order.join("") + (SYMBOLS[last] ?? (last.length === 1 ? last.toUpperCase() : last[0].toUpperCase() + last.slice(1)));
}

// Why a key can't be the Toggle Shortcut, or null if it can.
export function rejectKey(key) {
  const parts = key.split("-");
  const last = key.endsWith("--") ? "-" : parts[parts.length - 1];
  const mods = new Set(key.endsWith("--") ? parts.slice(0, -2) : parts.slice(0, -1));
  if (!last || MODIFIERS.includes(last)) return "incomplete";
  if (!mods.has("cmd") && !mods.has("ctrl") && !mods.has("alt")) return "Use ⌘, ⌃ or ⌥ with it, so it doesn't type a character.";
  const only = (m) => mods.size === 1 && mods.has(m);
  if (only("ctrl") && /^[a-z[]$/.test(last)) return "Terminal programs need ⌃ + letters (⌃C, ⌃R…). Add ⌘ or ⌥.";
  if (only("alt") && /^[a-z0-9]$/.test(last)) return "⌥ + letters and digits type characters on many keyboards. Add ⌘ or ⌃, or pick a symbol.";
  return null;
}

// What else uses `key`, as [section, action] pairs (Patou's own excluded).
export async function keyUsers(key) {
  const { data } = await readKeys();
  const users = [];
  for (const [section, keys] of Object.entries(data)) {
    if (keys && typeof keys === "object" && key in keys && !isPatou(keys[key])) {
      const a = keys[key];
      users.push([section, typeof a === "string" ? a : a?.command ?? JSON.stringify(a)]);
    }
  }
  return users;
}

// Removes every binding to Patou from keys.json (backed up first).
export async function removeShortcut() {
  const { text, data } = await readKeys();
  let changed = false;
  for (const keys of Object.values(data)) {
    if (!keys || typeof keys !== "object") continue;
    for (const [k, action] of Object.entries(keys)) if (isPatou(action)) (delete keys[k], (changed = true));
  }
  if (!changed) return;
  await writeTextFile(`${keysPath()}.before-patou-${Date.now()}`, text, null);
  await writeTextFile(keysPath(), JSON.stringify(data, null, 2) + "\n", text);
}

// Removes Patou: the shortcut and settings here, then remove.sh stops
// everything and deletes the Models, logs and finally the mod folder.
export async function removePatou() {
  await removeShortcut();
  setShared(KEY, null);
  const mod = `${appHome()}/mods/patou`;
  // Detached and a moment later: deleting the folder unloads this mod.
  const r = await exec("/bin/sh", ["-c", '(sleep 1; "$0/remove.sh" "$0") </dev/null >/dev/null 2>&1 &', mod]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Could not remove Patou.");
}

// Binds `key` to Patou in the global section, removing Patou's other
// bindings and, when replacing, the key's other uses. Backs keys.json up first.
export async function setShortcut(key) {
  const { text, data } = await readKeys();
  for (const keys of Object.values(data)) {
    if (!keys || typeof keys !== "object") continue;
    for (const [k, action] of Object.entries(keys)) if (isPatou(action) || k === key) delete keys[k];
  }
  (data.global ??= {})[key] = ACTION;
  if (text != null) await writeTextFile(`${keysPath()}.before-patou-${Date.now()}`, text, null);
  await writeTextFile(keysPath(), JSON.stringify(data, null, 2) + "\n", text);
  await exec("sleep", ["0.8"]); // Herdr reloads keys.json and reports problems in keys.error
  const error = await readTextFile(`${appHome()}/keys.error`).catch(() => null);
  if (error) throw new Error(`Herdr rejected keys.json: ${error.trim()}`);
}
