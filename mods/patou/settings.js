// Patou's settings and the Models it offers.
//
// Settings live in Herdr's mod state (shared("patou.settings")), so every
// copy of the mod (the REC window, the Settings tab) sees the same values.
// The Recorder gets them as environment variables when a session starts.
//
// Which Model is installed is kept on disk, next to the Models
// (~/.local/share/patou/models/current), because download.sh switches it
// even when no Settings tab is open.

import { exec, home, panes, readTextFile, run, setShared, shared } from "herdr";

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
  const files = new Set(list.split("\n").filter(Boolean));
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
