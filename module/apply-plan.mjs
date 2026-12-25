/**
 * Works out exactly what has to change in a world document to make it match `target`, without
 * touching anything else. Pure: the Foundry side only carries the plan out.
 *
 * The plan is a PATCH, applied as an ordinary (merging) Foundry update. It never asks Foundry to
 * replace a whole object: the system's own follow-up updates reuse the options of the update that
 * triggered them, and a "replace, don't merge" option reaching one of those wipes every flag on
 * the document (found live, 24 December 2026).
 *
 * - Only leaves that differ are written. Lists are written whole (Foundry replaces arrays).
 * - Flags: only the scopes the target carries are touched; inside those, a key the target no
 *   longer has is removed. Every other scope, this module's own link included, is left alone.
 * - System data and the prototype token are merged; nothing is removed from them.
 * - Play state (current hit points, uses spent, prepared spells) keeps its present value.
 * - Embedded documents are matched by ID: unchanged ones are left alone, and effects on an item
 *   are reconciled on that item, so nothing is recreated that does not need to be.
 */
import { MODULE_ID } from "./constants.mjs";
import { canonical, clone } from "./ids.mjs";
import { isPlayState } from "./diff.mjs";
import { sanitise } from "./serialise.mjs";

export const EMBEDDED_TYPES = Object.freeze({ Actor: [["items", "Item"], ["effects", "ActiveEffect"]], Item: [["effects", "ActiveEffect"]], JournalEntry: [["pages", "JournalEntryPage"]], RollTable: [["results", "TableResult"]],
  Scene: [["levels", "Level"], ["walls", "Wall"], ["lights", "AmbientLight"], ["tiles", "Tile"], ["drawings", "Drawing"], ["notes", "Note"], ["sounds", "AmbientSound"], ["regions", "Region"]], Macro: [] });
/** Documents with no TRG Prime data model of their own: every field the library's version carries is compared, none is assumed. */
const PLAIN = new Set(["Scene", "Macro", "Level", "Wall", "AmbientLight", "Tile", "Drawing", "Note", "AmbientSound", "Region", "RegionBehavior"]);
const NEVER = ["_id", "_stats", "ownership", "folder", "sort", "flags", "author", "tokens", "behaviors"];
/** Marks a key to be removed. The Foundry side turns it into the running version's deletion operator. */
export const DELETE = Object.freeze({ "trg-shared-library-delete": true });
const SCALAR_KEYS = ["name", "img", "description", "formula", "replacement", "displayRoll", "type", "text", "weight", "range", "drawn", "disabled", "transfer", "tint", "origin", "statuses", "changes", "duration"];
const OBJECT_KEYS = ["system", "prototypeToken", "title", "image", "video", "src"];
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);

/** The smallest patch that turns `from` into `to`. `remove`: also delete keys `to` no longer has. Play-state leaves are skipped. */
export function patch(from, to, { remove = false, label = "" } = {}) {
  const out = {};
  for (const key of Object.keys(to ?? {})) {
    const path = label ? `${label}.${key}` : key; const a = from?.[key]; const b = to[key];
    if (isPlayState(path) && from && key in from) continue;
    if (isObject(b)) { if (isObject(a)) { const inner = patch(a, b, { remove, label: path }); if (Object.keys(inner).length) out[key] = inner; } else out[key] = clone(b); }
    else if (canonical(a) !== canonical(b)) out[key] = clone(b);
  }
  if (remove) for (const key of Object.keys(from ?? {})) if (!(key in (to ?? {}))) out[key] = DELETE;
  return out;
}

function fieldsPatch(current, target, label, type = null) {
  let out = {};
  if (PLAIN.has(type)) {
    // A merging patch of everything the target says, lists of embedded documents apart. What the target does not mention (a scene's tokens, whether it is active) is not touched.
    const t = { ...target }; for (const key of NEVER) delete t[key]; for (const [key] of EMBEDDED_TYPES[type] ?? []) delete t[key];
    out = patch(current, t);
  } else for (const key of SCALAR_KEYS) if (key in target && canonical(target[key]) !== canonical(current[key])) out[key] = clone(target[key]);
  if (!PLAIN.has(type)) for (const key of OBJECT_KEYS) if (isObject(target[key])) { const p = isObject(current[key]) ? patch(current[key], target[key], { label: label ? `${label}.${key}` : key }) : clone(target[key]); if (Object.keys(p).length) out[key] = p; } else if (key in target && !isObject(target[key]) && canonical(target[key]) !== canonical(current[key])) out[key] = clone(target[key]);
  const flags = {};
  for (const scope of Object.keys(target.flags ?? {})) {
    if (scope === MODULE_ID || !isObject(target.flags[scope])) continue;
    const p = isObject(current.flags?.[scope]) ? patch(current.flags[scope], target.flags[scope], { remove: true }) : clone(target.flags[scope]);
    if (Object.keys(p).length) flags[scope] = p;
  }
  if (Object.keys(flags).length) out.flags = flags;
  return out;
}

function planList(wanted, have, type) {
  const wantedIds = new Set(wanted.map((x) => x._id)); const haveById = new Map(have.map((x) => [x._id, x]));
  const strip = (x) => { const c = clone(x); delete c._stats; delete c.ownership; delete c.sort; delete c.folder; if (c.flags) delete c.flags[MODULE_ID]; return c; };
  const plan = { type, remove: have.filter((x) => !wantedIds.has(x._id)).map((x) => x._id), change: [], create: wanted.filter((x) => !haveById.has(x._id)).map(strip), nested: [] };
  for (const w of wanted) {
    const h = haveById.get(w._id); if (!h) continue;
    const p = fieldsPatch(h, w, type === "Item" ? "x" : "", type);
    if (Object.keys(p).length) plan.change.push({ _id: w._id, ...p });
    if (type === "Item" && Array.isArray(w.effects)) { const inner = planList(w.effects, h.effects ?? [], "ActiveEffect"); if (inner.remove.length || inner.change.length || inner.create.length) plan.nested.push({ parentId: w._id, ...inner }); }
    if (type === "Region" && Array.isArray(w.behaviors)) { const inner = planList(w.behaviors, h.behaviors ?? [], "RegionBehavior"); if (inner.remove.length || inner.change.length || inner.create.length) plan.nested.push({ parentId: w._id, collection: "regions", ...inner }); }
  }
  return plan;
}

/**
 * @param {object} current  the world document's stored data (toObject())
 * @param {object} target   the data it should have (picture paths already local)
 * @returns {{update:object, lists:object[], touched:boolean}}
 */
export function planUpdate(current, target, documentName) {
  // A scene is compared as it would be shared: what the library never carries (tokens, aura regions, a region's
  // script, the Gamesmaster's own sound files, journal links on map notes) is not in the comparison, so it is never removed or cleared.
  if (documentName === "Scene") current = sanitise(current, { documentType: "Scene", keepFlagScopes: Object.keys(current.flags ?? {}) }).document;
  const update = fieldsPatch(current, target, "", documentName);
  const lists = [];
  for (const [key, type] of EMBEDDED_TYPES[documentName] ?? []) if (Array.isArray(target[key])) { const p = planList(target[key], current[key] ?? [], type); if (p.remove.length || p.change.length || p.create.length || p.nested.length) lists.push({ key, ...p }); }
  return { update, lists, touched: Object.keys(update).length > 0 || lists.length > 0 };
}

/** Replace every DELETE marker using `remove(key)` → [key, value], the running Foundry's way of deleting a key. */
export function resolveDeletes(value, remove) {
  if (Array.isArray(value) || !isObject(value)) return value;
  const out = {};
  for (const [key, v] of Object.entries(value)) { if (v === DELETE) { const [k, marker] = remove(key); out[k] = marker; } else out[key] = resolveDeletes(v, remove); }
  return out;
}
