/**
 * Dependencies: what a shared entry needs in order to work, and whether this installation has it.
 * Identity is always an ID or UUID, never a name.
 */
import { KNOWN_SOURCEBOOKS, SYSTEM_ID, compareVersions, packCollection } from "./constants.mjs";
import { walk } from "./ids.mjs";

export const STATUS = Object.freeze({ installed: "installed", library: "library", missing: "missing", incompatible: "incompatible", optional: "optional", unresolved: "unresolved" });
export const STATUS_LABEL = Object.freeze({ installed: "Installed and available", library: "Available in the library", missing: "Missing", incompatible: "Incompatible", optional: "Optional", unresolved: "Unresolved" });
const SHARED_UUID_RE = /^Compendium\.world\.shared-([a-z-]+)\.(?:[A-Za-z]+\.)?([A-Za-z0-9]{16})$/;
const SOURCE_RE = /^Compendium\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.(?:[A-Za-z]+\.)?([A-Za-z0-9]{16})$/;

/**
 * Read a sanitised document and say what it depends on.
 * @returns {{requires:object[], dependencies:object[]}}  `requires` are packages; `dependencies` are documents and artwork
 */
export function collectDependencies(document, { report, assets = [], artModules = new Set(), system, modules = [] }) {
  const moduleInfo = new Map(modules.map((m) => [m.id, m]));
  const needs = new Map(); // module id → { reasons:Set, optional }
  const need = (id, reason, optional) => {
    if (!id || id === SYSTEM_ID || id === "world" || id === "core") return;
    const n = needs.get(id) ?? { reasons: new Set(), optional: true };
    n.reasons.add(reason); n.optional = n.optional && optional; needs.set(id, n);
  };
  const dependencies = new Map();
  const known = new Set([...KNOWN_SOURCEBOOKS.map((b) => b.id), ...modules.map((m) => m.id)]);

  walk(document, (value, key, parent, path) => {
    if (key === "flags" && value && typeof value === "object") for (const scope of Object.keys(value)) if (known.has(scope)) need(scope, "automation data", false);
    if (key === "compendiumSource" && typeof value === "string") {
      const m = SOURCE_RE.exec(value); if (!m) return undefined;
      const shared = SHARED_UUID_RE.exec(value);
      const top = !path.includes("[");
      if (shared) { if (!top) dependencies.set(`shared:${shared[2]}`, { kind: "shared", id: shared[2], pack: shared[1], uuid: value, optional: true, embedded: true, name: parent?.name ?? null }); return undefined; }
      need(m[1], "content copied from its compendia", true);
      if (!top) dependencies.set(`compendium:${value}`, { kind: "compendium", uuid: value, package: m[1], pack: m[2], id: m[3], optional: true, embedded: true });
    }
    return undefined;
  });
  // The owner of an embedded source is named for the dependency list (a label only; identity is the UUID).
  for (const item of document.items ?? []) { const d = dependencies.get(`compendium:${item._stats?.compendiumSource}`); if (d) { d.name = item.name; d.type = item.type; } }

  for (const link of report?.compendiumLinks ?? []) {
    const shared = SHARED_UUID_RE.exec(link.uuid);
    if (shared) dependencies.set(`shared:${shared[2]}`, { kind: "shared", id: shared[2], pack: shared[1], uuid: link.uuid, optional: false, embedded: false });
    else { need(link.pkg, "linked content", false); dependencies.set(`compendium:${link.uuid}`, { kind: "compendium", uuid: link.uuid, package: link.pkg, pack: link.pack, id: link.id, optional: false, embedded: false }); }
  }
  for (const r of report?.remapped ?? []) { const shared = SHARED_UUID_RE.exec(r.to); if (shared) dependencies.set(`shared:${shared[2]}`, { kind: "shared", id: shared[2], pack: shared[1], uuid: r.to, optional: false, embedded: false }); }
  for (const w of report?.worldLinks ?? []) dependencies.set(`world:${w.ref}`, { kind: "world", ref: w.ref, optional: false });
  for (const id of artModules) need(id, "artwork", false);
  for (const a of assets) dependencies.set(`asset:${a.sha256}`, { kind: "asset", sha256: a.sha256, path: a.path, role: a.role, optional: false });

  const requires = [{ kind: "system", id: system.id, version: system.version, optional: false }];
  for (const [id, n] of [...needs].sort((a, b) => a[0].localeCompare(b[0]))) {
    requires.push({ kind: "module", id, title: moduleInfo.get(id)?.title ?? KNOWN_SOURCEBOOKS.find((b) => b.id === id)?.title ?? id, version: moduleInfo.get(id)?.version ?? null, optional: n.optional, reasons: [...n.reasons].sort() });
  }
  return { requires, dependencies: [...dependencies.values()] };
}

/**
 * Classify what an entry needs against this installation.
 * @param {object} ctx
 * @param {{id:string,version:string}} ctx.system
 * @param {Map<string,{active:boolean,version:string}>} ctx.modules     installed modules
 * @param {(dep:object)=>boolean|null} ctx.hasCompendium   is that compendium document present? null = cannot tell
 * @param {Set<string>} ctx.localShared    shared IDs already in this world's shared compendia
 * @param {Set<string>} ctx.libraryShared  shared IDs in the library
 * @param {Set<string>} ctx.localAssets    artwork checksums on this PC
 * @param {Set<string>} ctx.libraryAssets  artwork checksums in the library
 * @param {Set<string>} [ctx.included]     artwork checksums travelling with this publication
 */
export function classifyDependencies(entry, ctx) {
  const rows = [];
  for (const r of entry.requires ?? []) {
    if (r.kind === "system") {
      if (r.id !== ctx.system.id) rows.push({ ...r, label: r.id, status: STATUS.incompatible, note: `Made for the system "${r.id}".` });
      else if (compareVersions(ctx.system.version, r.version) < 0) rows.push({ ...r, label: `TRG Prime ${r.version}`, status: STATUS.unresolved, note: `Published with TRG Prime ${r.version}; this world has ${ctx.system.version}. Update the system to be sure everything works.` });
      else rows.push({ ...r, label: `TRG Prime ${r.version}`, status: STATUS.installed, note: `This world has ${ctx.system.version}.` });
      continue;
    }
    const m = ctx.modules.get(r.id); const label = r.title ?? r.id; const why = (r.reasons ?? []).join(", ");
    if (m?.active) {
      const older = r.version && compareVersions(m.version, r.version) < 0;
      rows.push({ ...r, label, status: older ? STATUS.unresolved : STATUS.installed, note: older ? `Published with version ${r.version}; this world has ${m.version}.` : `Version ${m.version}. Used for: ${why}.` });
    } else if (r.optional) rows.push({ ...r, label, status: STATUS.optional, note: `${m ? "Installed but not enabled" : "Not installed"}. Only the origin of copied content; the copies travel with the entry.` });
    else rows.push({ ...r, label, status: STATUS.missing, note: `${m ? "Installed but not enabled in this world" : "Not installed"}. Needed for: ${why}.` });
  }
  for (const d of entry.dependencies ?? []) {
    if (d.kind === "asset") {
      if (ctx.included?.has(d.sha256)) rows.push({ ...d, label: `Artwork (${d.role})`, status: STATUS.library, note: "Included with this publication." });
      else if (ctx.localAssets.has(d.sha256)) rows.push({ ...d, label: `Artwork (${d.role})`, status: STATUS.installed, note: "Already on this PC." });
      else if (ctx.libraryAssets.has(d.sha256)) rows.push({ ...d, label: `Artwork (${d.role})`, status: STATUS.library, note: "Will be downloaded." });
      else rows.push({ ...d, label: `Artwork (${d.role})`, status: STATUS.missing, note: "Not in the library; a placeholder picture is used." });
    } else if (d.kind === "shared") {
      const label = d.name ? `Shared entry: ${d.name}` : `Shared entry ${d.id}`;
      if (ctx.localShared.has(d.id)) rows.push({ ...d, label, status: STATUS.installed, note: "In this world's shared compendia." });
      else if (ctx.libraryShared.has(d.id)) rows.push({ ...d, label, status: STATUS.library, note: "Requires download; retrieved automatically." });
      else if (d.optional) rows.push({ ...d, label, status: STATUS.optional, note: "The origin of an embedded copy; no longer in the library." });
      else rows.push({ ...d, label, status: STATUS.missing, note: "Linked from this entry but not in the library." });
    } else if (d.kind === "compendium") {
      const label = d.name ? `${d.name} (${d.package}.${d.pack})` : d.uuid;
      const has = ctx.hasCompendium(d);
      if (has === true) rows.push({ ...d, label, status: STATUS.installed, note: d.embedded ? "Origin of an embedded copy." : "Linked compendium entry." });
      else if (d.embedded) rows.push({ ...d, label, status: STATUS.optional, note: "Origin not present here; the embedded copy travels with the entry." });
      else if (has === false) rows.push({ ...d, label, status: STATUS.missing, note: "A link in the text points at a compendium entry this world does not have." });
      else rows.push({ ...d, label, status: STATUS.unresolved, note: "Could not be checked." });
    } else if (d.kind === "world") rows.push({ ...d, label: d.ref, status: STATUS.unresolved, note: "A link to a document in the author's own world. It will not open anywhere else unless that document is shared too." });
  }
  const count = (s) => rows.filter((r) => r.status === s).length;
  return { rows, missing: count(STATUS.missing), unresolved: count(STATUS.unresolved), incompatible: count(STATUS.incompatible), blocking: rows.filter((r) => r.status === STATUS.incompatible || (r.status === STATUS.missing && !r.optional)).length };
}

/** Every shared entry reachable from `ids`, each once, however the links loop. */
export function sharedClosure(ids, linksOf) {
  const seen = new Set(); const stack = [...ids];
  while (stack.length) { const id = stack.pop(); if (seen.has(id)) continue; seen.add(id); for (const next of linksOf(id) ?? []) if (!seen.has(next)) stack.push(next); }
  return seen;
}

export const sharedUuid = (pack, documentType, id) => `Compendium.${packCollection(pack)}.${documentType}.${id}`;
export const parseSharedUuid = (uuid) => { const m = SHARED_UUID_RE.exec(String(uuid ?? "")); return m ? { pack: m[1], id: m[2] } : null; };
