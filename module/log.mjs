import { MODULE_TITLE } from "./constants.mjs";

/** Token shapes GitHub issues, and bearer headers. Anything matching is masked before it is logged or shown. */
const SECRET_PATTERNS = [
  /\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g,
  /\b(github_pat_[A-Za-z0-9_]{20,})\b/g,
  /(Bearer\s+)[A-Za-z0-9_\-.]{12,}/gi,
  /("?(?:access_token|refresh_token|device_code|client_secret)"?\s*[:=]\s*"?)[^"&\s,}]+/gi
];

/** Mask anything that looks like a credential. Used by the logger, error text and diagnostics. */
export function redact(value) {
  let text;
  if (typeof value === "string") text = value;
  else if (value instanceof Error) text = `${value.name}: ${value.message}`;
  else { try { text = JSON.stringify(value); } catch { text = String(value); } }
  text = text ?? "";
  text = text.replace(SECRET_PATTERNS[0], "[hidden]").replace(SECRET_PATTERNS[1], "[hidden]");
  text = text.replace(SECRET_PATTERNS[2], "$1[hidden]").replace(SECRET_PATTERNS[3], "$1[hidden]");
  return text;
}

const HISTORY_LIMIT = 200;
const history = [];
let debugEnabled = () => false;

export function setDebugSource(fn) { debugEnabled = fn; }

function write(level, parts) {
  const line = parts.map(redact).join(" ");
  history.push({ time: new Date().toISOString(), level, line });
  if (history.length > HISTORY_LIMIT) history.shift();
  if (level === "debug" && !debugEnabled()) return;
  const sink = globalThis.console?.[level === "debug" ? "log" : level] ?? globalThis.console?.log;
  sink?.call(globalThis.console, `${MODULE_TITLE} | ${line}`);
}

export const log = {
  debug: (...p) => write("debug", p),
  info: (...p) => write("info", p),
  warn: (...p) => write("warn", p),
  error: (...p) => write("error", p),
  /** Recent lines, already redacted, for the Diagnostics view. */
  history: () => history.map((h) => ({ ...h }))
};

/** An error whose `plain` text is safe and useful to show a Gamesmaster. */
export class LibraryError extends Error {
  constructor(code, plain, { cause = null, recovery = "" } = {}) {
    super(redact(plain));
    this.name = "LibraryError";
    this.code = code;
    this.recovery = recovery;
    if (cause) this.cause = cause;
  }
}
