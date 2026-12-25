/**
 * The library browser's search: free text, general filters, the facts of facets.mjs, sorting and saved searches.
 * Pure: it works on index rows and returns rows.
 */
import { FACETS } from "./facets.mjs";

export const SORTS = Object.freeze(["name", "updated", "created", "level", "author", "category", "version"]);
export const emptyQuery = () => ({ text: "", pack: "", kind: "", status: "", author: "", source: "", tag: "", requires: "", validation: "", favourite: false, from: "", to: "", sort: "name", dir: "asc", facets: {} });

const lower = (v) => String(v ?? "").toLowerCase();
const has = (v) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length);

/** Is anything set beyond the defaults? Drives the Clear filters control. */
export function isActive(q) {
  const e = emptyQuery();
  return Object.keys(e).some((k) => (k === "facets" ? Object.values(q.facets ?? {}).some((f) => has(f?.value) || has(f?.min) || has(f?.max)) : k !== "sort" && k !== "dir" && q[k] !== e[k]));
}

export function matches(row, q, { favourites = new Set(), local = new Set() } = {}) {
  if (q.pack && row.pack !== q.pack) return false;
  if (q.kind && row.facets?.kind !== q.kind) return false;
  if (q.status) {
    if (q.status === "here") { if (!local.has(row.id)) return false; }
    else if (q.status === "notHere") { if (local.has(row.id) || row.status === "archived") return false; }
    else if (q.status === "variant") { if (!row.parent) return false; }
    else if ((row.status ?? "published") !== q.status) return false;
  }
  if (q.status !== "archived" && row.status === "archived") return false;
  if (q.author && lower(row.author) !== lower(q.author)) return false;
  if (q.source && lower(row.source) !== lower(q.source)) return false;
  if (q.tag && !(row.tags ?? []).some((t) => lower(t) === lower(q.tag))) return false;
  if (q.requires && !(row.requires ?? []).includes(q.requires)) return false;
  if (q.validation && (row.validation ?? "none") !== q.validation) return false;
  if (q.favourite && !favourites.has(row.id)) return false;
  const day = String(row.updated ?? "").slice(0, 10);
  if (q.from && (!day || day < q.from)) return false;
  if (q.to && (!day || day > q.to)) return false;
  for (const [key, f] of Object.entries(q.facets ?? {})) {
    const value = row.facets?.[key];
    if (has(f?.min) || has(f?.max)) { if (typeof value !== "number") return false; if (has(f.min) && value < Number(f.min)) return false; if (has(f.max) && value > Number(f.max)) return false; }
    if (has(f?.value)) {
      if (f.value === true || f.value === "yes") { if (value !== true) return false; }
      else if (f.value === "no") { if (value === true) return false; }
      else if (Array.isArray(value)) { if (!value.some((v) => lower(v) === lower(f.value))) return false; }
      else if (!lower(value).includes(lower(f.value))) return false;
    }
  }
  const words = lower(q.text).split(/\s+/).filter(Boolean);
  if (words.length) {
    const hay = lower([row.name, row.description, row.author, row.authorName, row.source, row.version, ...(row.tags ?? []), ...(row.traits ?? []), ...Object.values(row.facets ?? {}).flat()].join(" \u0001 "));
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

export function sortRows(rows, { sort = "name", dir = "asc" } = {}, { packLabel = (p) => p } = {}) {
  const key = { name: (r) => lower(r.name), updated: (r) => String(r.updated ?? ""), created: (r) => String(r.created ?? r.updated ?? ""), level: (r) => r.facets?.el ?? r.effectiveLevel ?? r.facets?.level ?? r.level ?? null, author: (r) => lower(r.authorName ?? r.author), category: (r) => lower(packLabel(r.pack)), version: (r) => String(r.version ?? "").split(".").map((n) => String(Number(n) || 0).padStart(6, "0")).join(".") }[sort] ?? ((r) => lower(r.name));
  const sign = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = key(a); const y = key(b);
    if (x === null && y === null) return lower(a.name).localeCompare(lower(b.name));
    if (x === null) return 1; if (y === null) return -1; // entries without the value go last, whichever way the sort runs
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c ? c * sign : lower(a.name).localeCompare(lower(b.name));
  });
}

export function search(rows, q, context = {}) { return sortRows(rows.filter((r) => matches(r, q, context)), q, context); }

/**
 * Which filters to offer, from the rows themselves. A general filter with one or no value, and a fact no entry has, are left out.
 * @returns {{general: object, kinds: string[], facets: object[]}}
 */
export function available(rows, kind = "") {
  const uniq = (get) => [...new Set(rows.flatMap((r) => get(r) ?? []).filter((v) => v !== null && v !== undefined).map((v) => String(v)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const general = { authors: uniq((r) => [r.author]), sources: uniq((r) => [r.source]), tags: uniq((r) => r.tags), requires: uniq((r) => r.requires), validation: uniq((r) => [r.validation ?? "none"]) };
  const kinds = Object.keys(FACETS).filter((k) => rows.some((r) => r.facets?.kind === k));
  const facets = [];
  if (kind && FACETS[kind]) {
    const of = rows.filter((r) => r.facets?.kind === kind);
    for (const [key, label, type] of FACETS[kind]) {
      const values = of.map((r) => r.facets[key]).filter(has); if (!values.length) continue;
      if (type === "number") facets.push({ key, label, type, min: Math.min(...values), max: Math.max(...values) });
      else if (type === "list") facets.push({ key, label, type, options: [...new Set(values.flat().map(String))].sort((a, b) => a.localeCompare(b)) });
      else facets.push({ key, label, type });
    }
  }
  return { general, kinds, facets };
}

/** Saved searches: a name and a query. Stored per user on this PC. */
export function saveSearch(list, name, q) { const clean = String(name ?? "").trim().slice(0, 60); if (!clean) return list; return [...list.filter((s) => s.name.toLowerCase() !== clean.toLowerCase()), { name: clean, query: JSON.parse(JSON.stringify(q)) }].sort((a, b) => a.name.localeCompare(b.name)); }
export const dropSearch = (list, name) => list.filter((s) => s.name !== name);
export function loadSearch(list, name) { const found = list.find((s) => s.name === name); return found ? { ...emptyQuery(), ...JSON.parse(JSON.stringify(found.query)), facets: { ...(found.query.facets ?? {}) } } : null; }
