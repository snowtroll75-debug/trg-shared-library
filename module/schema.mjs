/**
 * The data repository: where things live and what a shared entry must look like.
 * One JSON file per document, named by its permanent shared ID (never its name).
 */
import { SHARED_PACKS, SYSTEM_ID } from "./constants.mjs";
import { canonical, checksumOf, isSharedId } from "./ids.mjs";
import { LibraryError } from "./log.mjs";

export const SCHEMA_VERSION = 1;
export const ENTRY_FORMAT = "trg-shared-entry";
export const MANIFEST_PATH = "manifest.json";
export const MAX_ENTRY_BYTES = 4 * 1024 * 1024;
export const DOCUMENT_TYPES = Object.freeze(["Actor", "Item", "JournalEntry", "RollTable", "Scene", "Macro"]);
/** Region behaviours that run code when a token moves. A shared scene never carries one. */
export const AUTOMATIC_BEHAVIOURS = Object.freeze(["executeScript", "executeMacro"]);
export const ASSET_KINDS = Object.freeze(["portraits", "tokens", "icons", "other"]);
export const ASSET_EXTENSIONS = Object.freeze(["png", "jpg", "jpeg", "webp", "gif", "avif"]);

export const packByKey = (key) => SHARED_PACKS.find((p) => p.key === key) ?? null;
export const packByRepo = (folder) => SHARED_PACKS.find((p) => p.repo === folder) ?? null;
export const entryPath = (packKey, id) => `${packByKey(packKey).repo}/${id}.json`;
export const assetPath = (kind, sha, ext) => `assets/${ASSET_KINDS.includes(kind) ? kind : "other"}/${sha}.${ext}`;

/** `actors/creatures/<id>.json` → { pack, id }, or null for anything that is not an entry. */
export function parseEntryPath(path) {
  const m = /^(.+)\/([A-Za-z0-9]{16})\.json$/.exec(path); if (!m) return null;
  const pack = packByRepo(m[1]); return pack ? { pack: pack.key, id: m[2] } : null;
}
/** `assets/tokens/<sha256>.png` → { kind, sha256, ext }. */
export function parseAssetPath(path) {
  const m = /^assets\/([a-z]+)\/([0-9a-f]{64})\.([a-z0-9]+)$/.exec(path);
  return m && ASSET_KINDS.includes(m[1]) && ASSET_EXTENSIONS.includes(m[3]) ? { kind: m[1], sha256: m[2], ext: m[3], path } : null;
}

/** The packs a document may be filed under, the usual one first. */
export function packsFor(documentType, type, source = null) {
  const fits = SHARED_PACKS.filter((p) => p.type === documentType && (p.types.length === 0 || p.types.includes(type)));
  const plain = fits.filter((p) => !p.tag); const tagged = fits.filter((p) => p.tag);
  if (documentType === "Actor" && type === "npc" && (source?.items ?? []).some((i) => i.type === "creature-type")) {
    const bestiary = tagged.find((p) => p.key === "bestiary");
    if (bestiary) return [bestiary, ...plain, ...tagged.filter((p) => p !== bestiary)];
  }
  return [...plain, ...tagged];
}

export function newManifest({ by, date }) {
  return {
    library: "TRG Prime – Shared Library", schemaVersion: SCHEMA_VERSION, system: SYSTEM_ID,
    created: { by, date },
    layout: {
      actors: ["pcs", "npcs", "creatures", "merchants", "templates"],
      items: ["weapons", "armour", "shields", "equipment", "consumables", "magical-items", "spells", "feats", "abilities", "backgrounds", "races", "heritages", "classes", "archetypes", "runes", "formulas"],
      assets: [...ASSET_KINDS], other: ["journals", "tables", "scenes", "macros", "contributors", "schemas", "archive"]
    }
  };
}

/** What may be done with a library whose manifest says this. */
export function checkManifest(manifest) {
  if (!manifest) return { ok: true, initialised: false };
  if (manifest.system !== SYSTEM_ID) return { ok: false, reason: `This library is for the system "${manifest.system}", not TRG Prime.` };
  if (!(Number(manifest.schemaVersion) >= 1)) return { ok: false, reason: "The library's manifest has no schema version." };
  if (manifest.schemaVersion > SCHEMA_VERSION) return { ok: false, newer: true, reason: `The library uses data format ${manifest.schemaVersion}; this module understands ${SCHEMA_VERSION}. Update the Shared Library module.` };
  return { ok: true, initialised: true };
}

const fail = (code, text) => { throw new LibraryError(code, text); };
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);

/**
 * Check a downloaded (or about-to-be-published) entry before anything is done with it.
 * Throws a LibraryError naming the first problem; returns the entry when it is sound.
 * Nothing in an entry is ever executed: it is data, checked field by field.
 */
export async function validateEntry(entry, { path = null } = {}) {
  if (!isObject(entry) || entry.format !== ENTRY_FORMAT) fail("data.notEntry", "This file is not a Shared Library entry.");
  if (!(Number.isInteger(entry.schemaVersion) && entry.schemaVersion >= 1)) fail("data.schema", "The entry has no schema version.");
  if (entry.schemaVersion > SCHEMA_VERSION) fail("data.newer", `The entry "${entry.name}" was published by a newer version of the Shared Library module. Update the module to receive it.`);
  if (!isSharedId(entry.id)) fail("data.id", "The entry's shared ID is malformed.");
  if (!DOCUMENT_TYPES.includes(entry.documentType)) fail("data.type", `The entry holds a "${entry.documentType}", which the library does not share.`);
  const pack = packByKey(entry.pack);
  if (!pack || pack.type !== entry.documentType) fail("data.pack", "The entry is filed under a compendium that does not hold its kind of document.");
  if (pack.types.length && !pack.types.includes(entry.type)) fail("data.pack", `A ${entry.type} cannot be filed under ${pack.label}.`);
  if (path !== null) {
    const where = parseEntryPath(path);
    if (!where || where.id !== entry.id || where.pack !== entry.pack) fail("data.path", "The entry's file name does not match its shared ID and category.");
  }
  if (typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 200) fail("data.name", "The entry has no usable name.");
  if (!isObject(entry.document) || entry.document.name !== entry.name) fail("data.document", "The entry's document is missing or does not match its name.");
  if (entry.documentType === "Actor" || entry.documentType === "Item") {
    if (entry.document.type !== entry.type) fail("data.document", "The entry's document type does not match its listing.");
    if (!isObject(entry.document.system)) fail("data.document", "The entry's document has no system data.");
  }
  if (entry.documentType === "Macro") {
    if (!["script", "chat"].includes(entry.document.type) || entry.document.type !== entry.type) fail("data.document", "The macro's kind does not match its listing.");
    if (typeof entry.document.command !== "string") fail("data.document", "The macro has no command text.");
    if ("author" in entry.document) fail("data.private", "The macro carries a world user, which is never shared.");
  }
  if (entry.documentType === "Scene") {
    // A scene is a map and its fittings. Nothing in one may act by itself on the receiving PC.
    if (Array.isArray(entry.document.tokens) && entry.document.tokens.length) fail("data.scene", "The scene carries tokens, which are never shared.");
    for (const key of ["active", "navigation", "playlist", "playlistSound", "journal", "journalEntryPage"]) if (entry.document[key]) fail("data.scene", "The scene carries world state or world references, which are never shared.");
    for (const region of entry.document.regions ?? []) for (const b of region?.behaviors ?? []) if (AUTOMATIC_BEHAVIOURS.includes(b?.type)) fail("data.scene", `The scene "${entry.name}" has a region that runs a script or macro by itself, so it was not used.`);
  }
  if (!isObject(entry.author) || typeof entry.author.login !== "string") fail("data.author", "The entry does not say who published it.");
  if (!(Number.isInteger(entry.revision) && entry.revision >= 1) || !/^\d+\.\d+\.\d+$/.test(entry.version ?? "")) fail("data.revision", "The entry's version or revision is malformed.");
  if (!Array.isArray(entry.revisions) || entry.revisions.length !== entry.revision) fail("data.revision", "The entry's revision history does not match its revision number.");
  if (entry.system?.id !== SYSTEM_ID) fail("data.system", "The entry was not made for TRG Prime.");
  for (const list of ["dependencies", "assets", "requires"]) if (!Array.isArray(entry[list])) fail("data.lists", `The entry's ${list} list is missing.`);
  for (const a of entry.assets) if (!parseAssetPath(a.path) || parseAssetPath(a.path).sha256 !== a.sha256) fail("data.asset", "The entry lists artwork under a malformed name.");
  for (const key of Object.keys(entry.document)) if (key === "ownership" || key === "folder") fail("data.private", "The entry carries world ownership or folder data, which is never shared.");
  if (canonical(entry).length > MAX_ENTRY_BYTES) fail("data.size", "The entry is too large.");
  const sum = await checksumOf(entry.document);
  if (sum !== entry.checksum) fail("data.checksum", `The entry "${entry.name}" does not match its checksum, so it was not used. It may have been damaged or edited by hand.`);
  return entry;
}

/** The entry's file text: stable key order and a trailing newline, so an unchanged entry is an unchanged file. */
export const entryText = (entry) => `${JSON.stringify(JSON.parse(canonical(entry)), null, 1)}\n`;
