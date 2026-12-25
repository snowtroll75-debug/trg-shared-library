/**
 * Artwork. Finds every image a document uses, decides whether it is referenced (Foundry, system or
 * module art that the other Gamesmaster already has) or custom (uploaded, once, under its checksum),
 * and rewrites paths in both directions. Files are named by SHA-256, so the same picture is stored
 * once however many entries use it and two different pictures can never collide.
 */
import { ASSET_ROOT } from "./constants.mjs";
import { ASSET_EXTENSIONS, assetPath } from "./schema.mjs";
import { walk } from "./ids.mjs";

export const ASSET_TOKEN = "@shared-asset/";
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
export const FALLBACKS = Object.freeze({ portraits: "icons/svg/mystery-man.svg", tokens: "icons/svg/mystery-man.svg", icons: "icons/svg/item-bag.svg", other: "icons/svg/hazard.svg" });
const IMG_TAG_RE = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])(.*?)\2/gi;
const TOKEN_RE = /^@shared-asset\/([0-9a-f]{64})\.([a-z0-9]+)$/;
const LOCAL_RE = new RegExp(`^/?${ASSET_ROOT}/([0-9a-f]{64})\\.([a-z0-9]+)$`);

export const extensionOf = (path) => (/\.([A-Za-z0-9]+)(?:[?#].*)?$/.exec(String(path)) ?? [])[1]?.toLowerCase() ?? "";
export const localAssetPath = (sha, ext) => `${ASSET_ROOT}/${sha}.${ext}`;
export const parseToken = (value) => { const m = TOKEN_RE.exec(String(value)); return m ? { sha256: m[1], ext: m[2] } : null; };

/** What kind of path this is, and so what happens to it. */
export function classifyImage(value) {
  const path = String(value ?? "").trim();
  if (!path) return { kind: "none" };
  if (parseToken(path)) return { kind: "shared", ...parseToken(path) };
  const local = LOCAL_RE.exec(decodeURI(path));
  if (local) return { kind: "shared", sha256: local[1], ext: local[2], local: true };
  if (/^data:/i.test(path)) return { kind: "inline" };
  if (/^(https?:)?\/\//i.test(path)) return { kind: "external" };
  const clean = decodeURI(path).replace(/^\//, "");
  if (/^(icons|ui)\//.test(clean)) return { kind: "foundry" };
  let m = /^systems\/([^/]+)\//.exec(clean); if (m) return { kind: "system", package: m[1] };
  m = /^modules\/([^/]+)\//.exec(clean); if (m) return { kind: "module", package: m[1] };
  const ext = extensionOf(clean);
  if (!ASSET_EXTENSIONS.includes(ext)) return { kind: "unsupported", ext };
  return { kind: "custom", ext, path: clean };
}

function roleOf(path, documentType) {
  if (/prototypeToken/.test(path)) return "tokens";
  if (/^img$/.test(path)) return documentType === "Actor" ? "portraits" : documentType === "Item" ? "icons" : "other";
  if (/^(items|effects)\[\d+\]\.(img|icon)$/.test(path) || /effects\[\d+\]\.(img|icon)$/.test(path)) return "icons";
  return "other";
}

/** Every image reference in a document: field values and <img> tags inside text. */
export function collectImages(document, documentType) {
  const found = [];
  walk(document, (value, key, parent, path) => {
    if (typeof value !== "string" || !value) return undefined;
    if (key === "img" || key === "icon" || key === "src" || key === "thumb") { found.push({ path, value, role: roleOf(path, documentType), field: true }); return undefined; }
    if (value.includes("<img")) for (const m of value.matchAll(IMG_TAG_RE)) found.push({ path, value: m[3], role: "other", field: false });
    return undefined;
  });
  return found;
}

/** Replace image references. `map(value)` returns the new value, or undefined to leave one alone. */
export function rewriteImages(document, map) {
  walk(document, (value, key) => {
    if (typeof value !== "string" || !value) return undefined;
    if (key === "img" || key === "icon" || key === "src" || key === "thumb") return map(value);
    if (value.includes("<img")) {
      const next = value.replace(IMG_TAG_RE, (whole, head, quote, src) => { const to = map(src); return to === undefined ? whole : `${head}${quote}${to}${quote}`; });
      return next === value ? undefined : next;
    }
    return undefined;
  });
  return document;
}

/** Does the file start the way its extension says? Stops a renamed file being stored as a picture. */
export function looksLikeImage(bytes, ext) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ascii = (from, to) => String.fromCharCode(...b.subarray(from, to));
  if (ext === "png") return b[0] === 0x89 && ascii(1, 4) === "PNG";
  if (ext === "jpg" || ext === "jpeg") return b[0] === 0xff && b[1] === 0xd8;
  if (ext === "gif") return ascii(0, 3) === "GIF";
  if (ext === "webp") return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (ext === "avif") return ascii(4, 8) === "ftyp";
  return false;
}

/**
 * Prepare a document's artwork for publication.
 * @param {object} document   sanitised data; rewritten in place
 * @param {object} o
 * @param {{portrait:boolean, token:boolean, icons:boolean, other:boolean}} o.include  what the author allows to be uploaded
 * @param {(path:string)=>Promise<Uint8Array|null>} o.read     a local file's bytes, or null if it cannot be read
 * @param {(bytes:Uint8Array)=>Promise<string>} o.hash
 * @param {Map<string,string>} o.existing   sha256 → repository path of artwork already in the library
 * @returns {{assets:object[], uploads:object[], issues:object[], modules:Set<string>}}
 */
export async function prepareAssets(document, documentType, { include, read, hash, existing = new Map() }) {
  const allowed = { portraits: include.portrait !== false, tokens: include.token !== false, icons: include.icons !== false, other: include.other !== false };
  const refs = collectImages(document, documentType);
  const assets = new Map(); const uploads = new Map(); const issues = []; const modules = new Set(); const replace = new Map();
  for (const ref of refs) {
    if (replace.has(ref.value)) continue;
    const c = classifyImage(ref.value);
    if (c.kind === "none" || c.kind === "foundry" || c.kind === "system") continue;
    if (c.kind === "module") { modules.add(c.package); continue; }
    if (c.kind === "external") { issues.push({ code: "external", role: ref.role, value: ref.value, text: "Links to a picture on the internet; it is shared as a link, not uploaded." }); continue; }
    if (c.kind === "inline" || c.kind === "unsupported") { replace.set(ref.value, FALLBACKS[ref.role]); issues.push({ code: c.kind, role: ref.role, value: ref.value.slice(0, 80), text: c.kind === "inline" ? "A picture embedded in the text was replaced with a placeholder." : `A .${c.ext || "?"} file is not a supported picture format; a placeholder is used.` }); continue; }
    if (!allowed[ref.role] && !(c.kind === "shared" && existing.has(c.sha256))) { replace.set(ref.value, FALLBACKS[ref.role]); issues.push({ code: "withheld", role: ref.role, value: ref.value, text: "Custom artwork not ticked for sharing; a placeholder is used." }); continue; }
    if (c.kind === "shared" && existing.has(c.sha256)) {
      replace.set(ref.value, `${ASSET_TOKEN}${c.sha256}.${c.ext}`);
      assets.set(c.sha256, { sha256: c.sha256, ext: c.ext, path: existing.get(c.sha256), role: ref.role });
      continue;
    }
    const bytes = await read(c.kind === "shared" ? localAssetPath(c.sha256, c.ext) : c.path);
    if (!bytes) { replace.set(ref.value, FALLBACKS[ref.role]); issues.push({ code: "broken", role: ref.role, value: ref.value, text: "The picture could not be found, so a placeholder is used." }); continue; }
    if (bytes.length > MAX_ASSET_BYTES) { replace.set(ref.value, FALLBACKS[ref.role]); issues.push({ code: "tooLarge", role: ref.role, value: ref.value, text: "The picture is larger than 20 MB; a placeholder is used." }); continue; }
    const ext = c.ext === "jpeg" ? "jpg" : c.ext;
    if (!looksLikeImage(bytes, ext)) { replace.set(ref.value, FALLBACKS[ref.role]); issues.push({ code: "notImage", role: ref.role, value: ref.value, text: "The file is not the kind of picture its name says; a placeholder is used." }); continue; }
    const sha = await hash(bytes);
    const path = existing.get(sha) ?? assetPath(ref.role, sha, ext);
    replace.set(ref.value, `${ASSET_TOKEN}${sha}.${ext}`);
    assets.set(sha, { sha256: sha, ext, path, role: ref.role, bytes: bytes.length, original: ref.value.split("/").pop() });
    if (!existing.has(sha)) uploads.set(sha, { path, bytes });
  }
  rewriteImages(document, (value) => replace.get(value));
  return { assets: [...assets.values()], uploads: [...uploads.values()], issues, modules };
}

/** On the receiving side: shared-asset tokens become local paths; a picture that is not available becomes a placeholder. */
export function localiseImages(document, documentType, available) {
  const missing = [];
  const roles = new Map(collectImages(document, documentType).map((r) => [r.value, r.role]));
  rewriteImages(document, (value) => {
    const token = parseToken(value); if (!token) return undefined;
    if (available.has(token.sha256)) return localAssetPath(token.sha256, token.ext);
    missing.push(token.sha256); return FALLBACKS[roles.get(value) ?? "other"];
  });
  return { document, missing: [...new Set(missing)] };
}
