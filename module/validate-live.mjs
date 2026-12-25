/**
 * Gathers the facts mechanical validation judges, using the installed system and (when present) the Codex.
 *
 * Everything here works on a document built in memory from data. Nothing is created in the world, nothing
 * is rolled, no hook that changes a world document runs, and the data itself is never altered: this is the
 * "isolated" check the brief asks for. The judgement of the facts is in validation.mjs.
 */
import { MODULE_ID, SYSTEM_ID } from "./constants.mjs";
import { CHECKLIST, judge, record, summarise } from "./validation.mjs";
import { getSetting, setSetting } from "./settings.mjs";

const CODEX_ID = "trg-prime-codex";
const FIENDS_ID = "fiends-and-fables-prime";
const REF_RE = /Compendium\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.(?:[A-Za-z]+\.)?([A-Za-z0-9]{16})/g;
const clone = (v) => foundry.utils.deepClone(v);

/** Statistics shown from a prepared actor, and required to be numbers. Paths are the system's own. */
const CALCULATED = [["Hit Points", "system.resources.hp.max"], ["Power Points", "system.resources.pp.max"], ["Defence", "system.combat.defence.total"], ["Attack", "system.combat.attack.total"], ["Initiative", "system.combat.initiative.total"], ["Fortitude", "system.combat.saves.fortitude.total"], ["Reflex", "system.combat.saves.reflex.total"], ["Will", "system.combat.saves.will.total"]];
/** Statistics a sourcebook module recorded on a creature, and where the system calculates the same thing. */
const PUBLISHED = [["hp", "Hit Points", "system.resources.hp.max"], ["defence", "Defence", "system.combat.defence.total"], ["initiative", "Initiative", "system.combat.initiative.total"], ["saves.fortitude", "Fortitude", "system.combat.saves.fortitude.total"], ["saves.reflex", "Reflex", "system.combat.saves.reflex.total"], ["saves.will", "Will", "system.combat.saves.will.total"]];

const get = (object, path) => foundry.utils.getProperty(object, path);
const isCreature = (name, type) => name === "Actor" && ["npc", "character", "companion", "familiar"].includes(type);

function build(documentName, data) {
  const cls = getDocumentClass(documentName);
  return new cls(clone(data));
}
function failuresOf(error) {
  const out = [];
  const walk = (failure, path) => {
    if (!failure) return;
    if (failure.message && !Object.keys(failure.fields ?? {}).length && !Object.keys(failure.elements ?? {}).length) out.push({ path, message: failure.message });
    for (const [k, f] of Object.entries(failure.fields ?? {})) walk(f, path ? `${path}.${k}` : k);
    for (const e of failure.elements ?? []) walk(e.failure, `${path}[${e.id}]`);
  };
  try { walk(error?.getFailure?.() ?? null, ""); } catch { /* fall through to the message */ }
  return out.length ? out.slice(0, 8) : [{ path: "", message: String(error?.message ?? error).split("\n").slice(0, 3).join(" ").slice(0, 300) }];
}

/**
 * Does an Active Effect key name a value the system has? The test is made on a blank actor of the same type, never on the
 * document itself: applying an effect creates whatever path it names, so the document always "has" its own keys.
 * The system adds bonuses of many kinds to a statistic (racial, circumstance, status…) without storing a field for each, so a
 * key passes when the group it belongs to exists. A wrong last word therefore cannot be caught; a wrong group can.
 */
function keyExists(host, key) {
  if (foundry.utils.hasProperty(host, key)) return true;
  const parent = foundry.utils.getProperty(host, key.split(".").slice(0, -1).join("."));
  return parent !== null && typeof parent === "object";
}

/** Hosts for checking an item's effect keys when the item is not on an actor. */
function blankHosts() {
  const out = [];
  for (const type of ["character", "npc"]) { try { out.push(build("Actor", { name: "Validation host", type })); } catch { /* a type the system does not offer */ } }
  return out;
}

function references(data) {
  const out = []; const seen = new Set();
  const walk = (value, where, key) => {
    if (typeof value === "string") {
      for (const m of value.matchAll(REF_RE)) {
        const ref = m[0]; const provenance = key === "compendiumSource" || key === "duplicateSource" || key === "exportSource";
        if (seen.has(`${ref}|${provenance}`)) continue; seen.add(`${ref}|${provenance}`);
        const pack = game.packs.get(`${m[1]}.${m[2]}`);
        out.push({ ref, where, provenance, resolved: Boolean(pack?.index.has(m[3])) });
      }
    } else if (Array.isArray(value)) value.forEach((v) => walk(v, v && typeof v === "object" && v.name ? `${where} → ${v.name}` : where, key));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { if (k === MODULE_ID) continue; walk(v, where, k); }
  };
  walk(data, data.name ?? "(document)", "");
  return out;
}

function effectsOf(data, documentName) {
  const list = [];
  const take = (owner, where) => { for (const e of owner.effects ?? []) for (const c of e.changes ?? e.system?.changes ?? []) if (c?.key) list.push({ where: `${where} → ${e.name ?? "(effect)"}`, effect: e.name ?? "(effect)", key: String(c.key) }); };
  take(data, data.name ?? "(document)");
  if (documentName === "Actor") for (const item of data.items ?? []) take(item, item.name ?? "(item)");
  return list;
}

function codexProbe(documentName, type, data) {
  const applies = isCreature(documentName, type) && type !== "character" ? "creature" : documentName === "Item" && ["spell", "feat", "ability"].includes(type) ? "design" : null;
  if (!applies) return { applies: false };
  const module = game.modules.get(CODEX_ID); const api = module?.active ? module.api : null;
  if (!api) return { applies: true, available: false };
  const base = { applies: true, available: true, version: module.version, kind: applies };
  try {
    if (applies === "creature") {
      // The Codex's ledger starts from the creature type. Vehicles, haunts and the like are actors without one.
      if (!(data.items ?? []).some((i) => i.type === "creature-type")) return { ...base, noType: true };
      const a = api.templates.analyseSource(clone(data));
      return { ...base, storedDP: a.stored?.dp ?? null, storedEL: a.stored?.el ?? null, calculatedDP: a.total ?? null, calculatedEL: a.metrics?.effectiveLevel ?? null, agrees: a.agrees ?? null,
        problems: (a.problems ?? []).map(String), unresolved: (a.ledger?.unresolved ?? []).map((u) => String(u?.label ?? u?.id ?? u)), unmatched: (a.importNotes?.unmatched ?? []).map((u) => String(u?.name ?? u?.label ?? u)), provisional: Boolean(a.importNotes?.provisional), source: a.metrics?.source ?? "" };
    }
    const recorded = data.flags?.[CODEX_ID]?.itemDesign ?? null;
    if (!recorded) return { ...base, recorded: false };
    if (type === "spell") { const r = api.spellDesign.review(api.spellDesign.spellFromItem(clone(data))); return { ...base, recorded: true, problems: (r.problems ?? []).map(String), gaps: (r.gaps ?? []).map(String) }; }
    const design = api.itemDesign.designFromItem(clone(data)); const r = api.itemDesign.review(design); let total = null;
    try { total = api.itemDesign.estimate(design)?.total ?? null; } catch { total = null; }
    return { ...base, recorded: true, problems: (r.problems ?? []).map(String), gaps: (r.gaps ?? []).map(String), total };
  } catch (error) { return { ...base, error: String(error?.message ?? error).slice(0, 300) }; }
}

/**
 * @param {object} data            document data (a world document's `toObject()`, or an entry's `document`)
 * @param {object} o
 * @param {string} o.documentName  Actor | Item | JournalEntry | RollTable | Scene | Macro
 * @param {object[]} [o.requires]  an entry's `requires` rows, already classified ({label, status, optional, version, have})
 * @param {object[]} [o.publication] findings from a dry publication run
 */
export function gather(data, { documentName, requires = [], publication = [] } = {}) {
  const type = data.type ?? (["Scene", "JournalEntry", "RollTable"].includes(documentName) ? "base" : "");
  const known = game.documentTypes?.[documentName] ?? [];
  const typeKnown = ["Scene", "JournalEntry", "RollTable"].includes(documentName) || known.includes(type);
  const probe = { documentType: documentName, type, name: data.name, typeKnown, knownTypes: known.filter((t) => t !== "base"), system: { id: game.system.id, version: game.system.version }, requires, publication, models: [], effects: [], references: [], calculated: [], broken: [], published: [] };

  // Embedded items one at a time, so a failure can be located.
  if (documentName === "Actor") {
    const itemTypes = game.documentTypes?.Item ?? [];
    for (const item of data.items ?? []) {
      const where = `Item: ${item.name ?? "(unnamed)"}`;
      if (!itemTypes.includes(item.type)) { probe.models.push({ where, name: item.name, type: item.type, known: false }); continue; }
      try { build("Item", item); probe.models.push({ where, name: item.name, type: item.type, known: true, failures: [] }); }
      catch (error) { probe.models.push({ where, name: item.name, type: item.type, known: true, failures: failuresOf(error) }); }
    }
  }
  let doc = null;
  if (typeKnown) {
    try { doc = build(documentName, data); probe.construct = { ok: true }; }
    catch (error) {
      // If only an embedded item is at fault, the items above already say so; try the document without the bad ones to carry on.
      const bad = new Set(probe.models.filter((m) => !m.known || m.failures?.length).map((m) => m.name));
      if (documentName === "Actor" && bad.size) { try { doc = build(documentName, { ...data, items: (data.items ?? []).filter((i) => !bad.has(i.name)) }); probe.construct = { ok: true }; probe.partial = [...bad]; } catch (again) { probe.construct = { ok: false, error: failuresOf(again).map((f) => `${f.path ? `${f.path}: ` : ""}${f.message}`).join("; ") }; } }
      else probe.construct = { ok: false, error: failuresOf(error).map((f) => `${f.path ? `${f.path}: ` : ""}${f.message}`).join("; ") };
    }
  }

  // Active Effect keys against a blank prepared actor.
  const changes = effectsOf(data, documentName);
  if (changes.length) {
    let hosts = [];
    if (documentName === "Actor") { try { hosts = [build("Actor", { name: "Validation host", type })]; } catch { hosts = []; } }
    else if (documentName === "Item") hosts = blankHosts();
    for (const c of changes) probe.effects.push({ ...c, exists: !c.key.startsWith("system.") || !hosts.length ? null : hosts.some((h) => keyExists(h, c.key)) });
  }

  probe.references = references(data);

  if (doc && isCreature(documentName, type) && !probe.partial) {
    for (const [label, path] of CALCULATED) { const value = get(doc, path); if (typeof value === "number" && Number.isFinite(value)) probe.calculated.push({ label, path, value }); else probe.broken.push({ label, path, value }); }
    const pub = data.flags?.[FIENDS_ID]?.published; const book = data.flags?.[FIENDS_ID]?.source?.book ?? "";
    if (pub && typeof pub === "object") for (const [key, label, path] of PUBLISHED) { const stored = get(pub, key); const calculated = get(doc, path); if (typeof stored === "number" && typeof calculated === "number") probe.published.push({ key, label, path, stored, calculated, reference: book ? `${book} (recorded on the creature)` : "Statistics recorded on the creature" }); }
  }
  if (documentName === "Macro") probe.macro = { type: data.type, lines: String(data.command ?? "").split("\n").length };
  probe.codex = probe.partial ? { applies: false } : codexProbe(documentName, type, data);

  const kind = isCreature(documentName, type) ? "creature" : documentName !== "Item" ? null : type === "spell" ? "spell" : ["feat", "ability"].includes(type) ? "feat" : "item";
  if (kind) { probe.notChecked = CHECKLIST[kind]; probe.notCheckedWhere = kind === "creature" ? "The system calculates with these; nothing independent confirms them" : ""; }
  return probe;
}

const environmentStamp = () => ({ system: game.system.version, codex: game.modules.get(CODEX_ID)?.active ? game.modules.get(CODEX_ID).version : null });

/** Acknowledgements a Gamesmaster made on this PC for a shared entry (a locked compendium document cannot hold them). */
const localAcks = (id) => (getSetting("validationAcks") ?? {})[id] ?? [];
export async function setLocalAcks(id, list) { const all = { ...(getSetting("validationAcks") ?? {}) }; if (list.length) all[id] = list; else delete all[id]; await setSetting("validationAcks", all); }

/** Acknowledgements that apply to a document: its own (a world document), the ones its author published, and this PC's. */
export function acknowledgementsFor(doc, entry = null) {
  const own = doc?.flags?.[MODULE_ID]?.validation?.acknowledged ?? [];
  const published = entry?.validation?.acknowledged ?? doc?.flags?.[MODULE_ID]?.entry?.validation?.acknowledged ?? [];
  const id = entry?.id ?? doc?.flags?.[MODULE_ID]?.entry?.id ?? null;
  const seen = new Set(); const out = [];
  for (const a of [...own, ...(id ? localAcks(id) : []), ...published]) if (a?.id && !seen.has(a.id)) { seen.add(a.id); out.push(a); }
  return out;
}

/**
 * Validate data. Never throws: a failure of the validator itself is reported as one Unverified finding.
 * @returns {{summary:object, record:object, probe:object}}
 */
export function validateData(data, { documentName, requires = [], publication = [], acknowledged = [] } = {}) {
  let probe; let findings;
  try { probe = gather(data, { documentName, requires, publication }); findings = judge(probe); }
  catch (error) {
    console.error(`${MODULE_ID} | validation could not run`, error);
    probe = { documentType: documentName, type: data?.type, name: data?.name, failed: true };
    findings = [{ id: "structure.validator.failed", area: "structure", check: "validator", severity: "unverified", title: "Validation could not be carried out", location: "", current: String(error?.message ?? error).slice(0, 300), expected: null, explanation: "The validator itself stopped. Nothing is known about this document from it.", suggestion: "", reference: "" }];
  }
  const summary = summarise(findings, acknowledged);
  const session = game.modules.get(MODULE_ID)?.api?.session?.() ?? {};
  return { probe, summary, record: record(summary, { by: session.login ?? game.user.name, at: new Date().toISOString(), ...environmentStamp() }) };
}

export const validationEnabled = () => getSetting("validation") !== false;
export { SYSTEM_ID };
