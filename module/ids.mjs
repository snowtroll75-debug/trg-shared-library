/** Identifiers, checksums and encodings. No Foundry globals: runs in the browser and under Node. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const subtle = () => globalThis.crypto.subtle;

/** A permanent shared ID: 16 characters, the shape of a Foundry document ID, drawn fresh (never a world ID). */
export function newSharedId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  let out = "";
  for (const b of bytes) { if (b < 248 && out.length < 16) out += ALPHABET[b % 62]; }
  return out.length === 16 ? out : newSharedId();
}
export const isSharedId = (value) => typeof value === "string" && /^[A-Za-z0-9]{16}$/.test(value);

export function toHex(buffer) { return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
export async function sha256Hex(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return toHex(await subtle().digest("SHA-256", bytes));
}

/** JSON with object keys sorted, so the same content always has the same text and checksum. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v === undefined ? null : v)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
export const checksumOf = (value) => sha256Hex(canonical(value));

export function bytesToBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = ""; const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) binary += String.fromCharCode.apply(null, view.subarray(i, i + chunk));
  return globalThis.btoa(binary);
}
export function base64ToBytes(text) {
  const binary = globalThis.atob(String(text).replace(/\s+/g, ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Visit every value of a plain structure. `fn(value, key, parent, path)` may replace a value by returning something other than undefined. */
export function walk(node, fn, path = "") {
  if (Array.isArray(node)) { node.forEach((v, i) => visit(node, i, v, fn, `${path}[${i}]`)); return; }
  if (node && typeof node === "object") for (const k of Object.keys(node)) visit(node, k, node[k], fn, path ? `${path}.${k}` : k);
}
function visit(parent, key, value, fn, path) {
  const replaced = fn(value, key, parent, path);
  if (replaced !== undefined) { parent[key] = replaced; value = replaced; }
  if (value && typeof value === "object") walk(value, fn, path);
}

export function getPath(object, path) { return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), object); }
export function setPath(object, path, value) {
  const keys = path.split("."); let o = object;
  for (const k of keys.slice(0, -1)) { if (o[k] == null || typeof o[k] !== "object") return false; o = o[k]; }
  if (!(keys.at(-1) in o)) return false;
  o[keys.at(-1)] = value; return true;
}
