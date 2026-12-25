/**
 * Comparing and merging documents. Pure.
 *
 * A document is flattened to rows keyed by a path. Embedded collections (items, effects, pages,
 * results) are keyed by embedded ID, so an item is the same item however the list is ordered and
 * however many share a name. Other arrays are compared whole. Play state (current hit points, uses
 * spent and so on) is not part of a document's design and is left out of every comparison: it
 * stays local.
 */
import { MODULE_ID, ASSET_ROOT } from "./constants.mjs";
import { canonical, clone } from "./ids.mjs";

const EMBEDDED = new Set(["items", "effects", "pages", "results", "levels", "walls", "lights", "tiles", "drawings", "notes", "sounds", "regions"]);
const SKIP_ROOT = new Set(["_id", "_stats", "ownership", "folder", "sort"]);
const PLAY_STATE = [/^system\.resources\.(hp|pp|ap|reactions|conviction|luck|endeavour)\.(value|temp|locked|spent)$/, /^flags\.trg-prime\.convictionGranted$/, /\.system\.(usesValue|prepared|sustained|reloadProgress|usedQuickLoadThisRound|attackedThisTurn|loaded|incubating|currentStage)$/];
const LOCAL_ASSET = new RegExp(`^/?${ASSET_ROOT}/([0-9a-f]{64}\\.[a-z0-9]+)$`);
const IMAGE_KEYS = new Set(["img", "src", "icon", "thumb"]);

export const isPlayState = (label) => PLAY_STATE.some((re) => re.test(label));
const isEmbeddedList = (key, value) => EMBEDDED.has(key) && Array.isArray(value) && value.every((x) => x && typeof x === "object" && typeof x._id === "string");
const normalise = (key, value) => (IMAGE_KEYS.has(key) && typeof value === "string" ? value.replace(LOCAL_ASSET, "@shared-asset/$1") : value);

/** path (array of segments) → { value, label, structural, name }. A segment is a key, or { c, id } for an embedded document. */
export function flatten(doc) {
  const rows = new Map();
  const put = (path, label, value, extra = {}) => rows.set(JSON.stringify(path), { path, label, value, ...extra });
  const walk = (node, path, label, owner) => {
    for (const key of Object.keys(node ?? {})) {
      if (!path.length && SKIP_ROOT.has(key)) continue;
      if (key === "_stats" || key === "_id" || key === "ownership" || key === "sort" || key === "folder") continue;
      if (key === "flags" && node.flags && typeof node.flags === "object") { for (const scope of Object.keys(node.flags)) if (scope !== MODULE_ID && scope !== "core" && node.flags[scope] !== null) visit(node.flags[scope], [...path, "flags", scope], `${label}flags.${scope}`, owner, scope); continue; }
      visit(node[key], [...path, key], `${label}${key}`, owner, key);
    }
  };
  const visit = (value, path, label, owner, key) => {
    if (isEmbeddedList(key, value)) {
      for (const child of value) {
        const seg = { c: key, id: child._id }; const name = child.name ?? child.text ?? child._id; const p = [...path.slice(0, -1), seg];
        const childLabel = `${label.slice(0, label.length - key.length)}${key}[${name}]`;
        put(p, childLabel, `${child.type ?? key.replace(/s$/, "")}: ${name}`, { structural: true, exists: true, name });
        walk(child, p, `${childLabel}.`, name);
      }
      return;
    }
    if (Array.isArray(value)) { put(path, label, canonical(value), { structural: true, name: owner }); return; }
    if (value && typeof value === "object") { walk(value, path, `${label}.`, owner); return; }
    if (value === undefined) return;
    put(path, label, normalise(key, value), { structural: IMAGE_KEYS.has(key), name: owner });
  };
  walk(doc, [], "", null);
  for (const [k, row] of rows) if (isPlayState(row.label)) rows.delete(k);
  return rows;
}

const same = (a, b) => (a === undefined ? b === undefined : b !== undefined && String(a) === String(b));
const show = (value) => (value === undefined ? "–" : value === "" ? "(empty)" : String(value));

/** Differences between two documents. */
export function diffDocuments(a, b) {
  const fa = flatten(a); const fb = flatten(b); const out = [];
  for (const key of new Set([...fa.keys(), ...fb.keys()])) {
    const x = fa.get(key); const y = fb.get(key);
    if (same(x?.value, y?.value)) continue;
    // An embedded document that exists on one side only is one difference, not one per field or per effect inside it.
    const ref = x ?? y; const other = ref === x ? fb : fa;
    if (ref.path.some((seg, i) => typeof seg === "object" && i < ref.path.length - 1 && !other.has(JSON.stringify(ref.path.slice(0, i + 1))))) continue;
    out.push({ key, path: ref.path, label: ref.label, a: x?.value, b: y?.value, structural: Boolean(ref.structural), exists: Boolean(ref.exists) });
  }
  return out;
}

/**
 * Three-way comparison: the revision both sides started from, the local document, the library's
 * current revision.
 * kind: "remote" (only the library changed it), "local" (only you did), "both" (the same change on
 * both sides), "conflict" (changed differently).
 */
export function threeWay(base, local, remote) {
  const fb = flatten(base); const fl = flatten(local); const fr = flatten(remote); const rows = [];
  const missingParent = (ref, map) => ref.path.some((seg, i) => typeof seg === "object" && i < ref.path.length - 1 && !map.has(JSON.stringify(ref.path.slice(0, i + 1))));
  for (const key of new Set([...fb.keys(), ...fl.keys(), ...fr.keys()])) {
    const b = fb.get(key); const l = fl.get(key); const r = fr.get(key);
    if (same(l?.value, r?.value)) { if (!same(b?.value, l?.value)) rows.push(row(key, b, l, r, "both")); continue; }
    const ref = l ?? r ?? b;
    // Fields inside an embedded document that one side does not have at all are covered by that document's own row.
    if (missingParent(ref, fl) || missingParent(ref, fr)) continue;
    if (same(b?.value, l?.value)) rows.push(row(key, b, l, r, "remote"));
    else if (same(b?.value, r?.value)) rows.push(row(key, b, l, r, "local"));
    else rows.push(row(key, b, l, r, "conflict"));
  }
  rows.sort((x, y) => x.label.localeCompare(y.label));
  const count = (k) => rows.filter((x) => x.kind === k).length;
  return { rows, remote: count("remote"), local: count("local"), conflicts: count("conflict"), both: count("both"), needsDecision: rows.filter((x) => x.kind === "conflict" || (x.kind === "remote" && x.structural)).length };
}
function row(key, b, l, r, kind) {
  const ref = l ?? r ?? b;
  return { key, path: ref.path, label: ref.label, kind, structural: Boolean(ref.structural), exists: Boolean(ref.exists), base: b?.value, local: l?.value, remote: r?.value, text: { base: show(b?.value), local: show(l?.value), remote: show(r?.value) } };
}

/**
 * The choice a row gets when nobody has made one. Compatible changes merge by themselves: what only
 * the library changed is taken, what only you changed is kept. A conflict keeps yours. A structural
 * change from the library (an embedded item added or removed, a list, a picture) is taken only in
 * "theirs" mode or by an explicit choice, never silently.
 */
export function defaultChoice(r, mode = "merge") {
  if (mode === "theirs") return r.kind === "local" || r.kind === "conflict" || r.kind === "remote" ? "remote" : "local";
  if (mode === "mine") return "local";
  if (r.kind === "remote") return r.structural ? "undecided" : "remote";
  if (r.kind === "conflict") return "undecided";
  return "local";
}

function locate(doc, path, create = false) {
  let node = doc;
  for (let i = 0; i < path.length - 1; i += 1) {
    const seg = path[i];
    if (typeof seg === "object") { node = (node[seg.c] ?? []).find((x) => x._id === seg.id); }
    else { if (node[seg] == null || typeof node[seg] !== "object") { if (!create) return null; node[seg] = {}; } node = node[seg]; }
    if (!node) return null;
  }
  return node;
}
function readAt(doc, path) {
  const parent = locate(doc, path); if (!parent) return undefined;
  const last = path.at(-1);
  return typeof last === "object" ? (parent[last.c] ?? []).find((x) => x._id === last.id) : parent[last];
}

/**
 * Build the merged document: the local one, with the library's value wherever the choice says so.
 * @param {Record<string,"local"|"remote">} choices  by row key; anything unlisted uses `defaultChoice`
 * @returns {{document:object, taken:number, undecided:object[]}}
 */
export function applyChoices(local, remote, rows, choices = {}, mode = "merge") {
  const doc = clone(local); let taken = 0; const undecided = [];
  const ordered = [...rows].sort((a, b) => Number(b.exists) - Number(a.exists) || a.path.length - b.path.length);
  for (const r of ordered) {
    const choice = choices[r.key] ?? defaultChoice(r, mode);
    if (choice === "undecided") { undecided.push(r); continue; }
    if (choice !== "remote" || r.kind === "both") continue;
    const last = r.path.at(-1); const parent = locate(doc, r.path, true); if (!parent) continue;
    const value = readAt(remote, r.path);
    if (typeof last === "object") {
      const list = (parent[last.c] ??= []); const at = list.findIndex((x) => x._id === last.id);
      if (value === undefined) { if (at >= 0) list.splice(at, 1); } else if (at >= 0) list[at] = clone(value); else list.push(clone(value));
    } else if (value === undefined) delete parent[last];
    else parent[last] = clone(value);
    taken += 1;
  }
  return { document: doc, taken, undecided };
}

/** A short account of what changed between two revisions, kept with the revision. */
export function summariseChanges(before, after) {
  const d = diffDocuments(before, after);
  const names = (pred) => [...new Set(d.filter(pred).map((x) => String(x.a ?? x.b)))].slice(0, 12);
  const added = names((x) => x.exists && x.a === undefined); const removed = names((x) => x.exists && x.b === undefined);
  const scalar = d.filter((x) => !x.exists);
  return { fields: scalar.length, added, removed, top: scalar.filter((x) => !x.structural).slice(0, 8).map((x) => `${x.label}: ${show(x.a)} → ${show(x.b)}`.slice(0, 160)) };
}
export function describeSummary(s) {
  if (!s) return "";
  const parts = [];
  if (s.added?.length) parts.push(`added ${s.added.join(", ")}`);
  if (s.removed?.length) parts.push(`removed ${s.removed.join(", ")}`);
  if (s.fields) parts.push(`${s.fields} field${s.fields === 1 ? "" : "s"} changed`);
  return parts.join("; ");
}
