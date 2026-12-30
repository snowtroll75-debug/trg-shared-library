/**
 * Turns a document's stored data into what is shared: the permanent configuration, without the
 * world it came from. Pure: takes plain data (a document's `toObject()`), returns plain data and a
 * report of everything it removed, reset or noticed, which the publish preview shows.
 */
import { KNOWN_SOURCEBOOKS, MODULE_ID, SYSTEM_ID, packCollection } from "./constants.mjs";
import { clone, getPath, setPath, walk } from "./ids.mjs";
import { AUTOMATIC_BEHAVIOURS } from "./schema.mjs";

/** A scene's embedded collections that are shared. Tokens are not: they belong to the world's actors and the session. */
export const SCENE_LISTS = Object.freeze(["levels", "walls", "lights", "tiles", "drawings", "notes", "sounds", "regions"]);
/** Scene fields that say how the scene stands in this world, not what it is. Left out, so an update never changes them. */
const SCENE_WORLD_STATE = ["active", "navigation", "navOrder", "playlist", "playlistSound", "journal", "journalEntryPage"];
const MEDIA_RE = /\.(ogg|oga|mp3|wav|flac|m4a|aac|opus|webm|mp4|m4v)(?:[?#].*)?$/i;
const isBundled = (path) => /^\/?(icons|ui|sounds|systems|modules)\//.test(decodeURI(String(path ?? "")));

/** GM-only text, left out unless the author ticks "Include GM notes". */
export const PRIVATE_FIELDS = Object.freeze(["system.gm.notes", "system.gm.treasure", "system.gm.faction", "system.gm.role", "system.details.notes"]);
/**
 * Item fields that record play, not design, with the value a fresh copy has. A weapon's `loaded` is left as it
 * is: official packs store it both ways (a sword is `false`), so it is not ours to normalise.
 */
export const ITEM_PLAY_STATE = Object.freeze({
  weapon: { reloadProgress: 0, usedQuickLoadThisRound: false, attackedThisTurn: false },
  spell: { prepared: false, sustained: false },
  affliction: { incubating: true, currentStage: 0 }
});
const WORLD_TYPES = "Actor|Item|JournalEntry|RollTable|Scene|Macro|Playlist|Cards|Adventure|Combat|ChatMessage|User|Folder";
const COMPENDIUM_RE = /Compendium\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.(?:(Actor|Item|JournalEntry|RollTable|Scene|Macro|Playlist|Cards|Adventure)\.)?([A-Za-z0-9]{16})/g;
const WORLD_RE = new RegExp(`(?<![A-Za-z0-9_.-])(${WORLD_TYPES})\\.([A-Za-z0-9]{16})(?![A-Za-z0-9])`, "g");
const SCRIPT_RE = /<script\b[\s\S]*?(?:<\/script\s*>|$)/gi;
const HANDLER_RE = /\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

const isTemporaryEffect = (e) => {
  const d = e?.duration ?? {};
  return (Array.isArray(e?.statuses) && e.statuses.length > 0) || ["seconds", "rounds", "turns", "value"].some((k) => Number(d[k]) > 0) || d.combat != null;
};

function keepFlagScopes(extra = []) {
  return new Set([SYSTEM_ID, ...KNOWN_SOURCEBOOKS.map((b) => b.id), ...extra]);
}

function cleanFlags(holder, keep, report, where) {
  if (!holder?.flags || typeof holder.flags !== "object") return;
  for (const scope of Object.keys(holder.flags)) {
    if (keep.has(scope)) continue;
    if (scope !== MODULE_ID && scope !== "core") report.droppedFlags.add(scope);
    delete holder.flags[scope];
  }
  void where;
}

function cleanStats(holder) {
  if (!holder?._stats) return;
  const { coreVersion = null, systemId = null, systemVersion = null, compendiumSource = null } = holder._stats;
  holder._stats = { coreVersion, systemId, systemVersion, compendiumSource };
}

function cleanEmbedded(holder, keep, report, where, state) {
  delete holder.ownership; delete holder.folder; delete holder.sort;
  cleanFlags(holder, keep, report, where); cleanStats(holder);
  if (Array.isArray(holder.effects)) {
    if (state === "restored") {
      const kept = [];
      for (const e of holder.effects) { if (isTemporaryEffect(e)) report.removedEffects.push({ name: e.name ?? "(effect)", on: where }); else kept.push(e); }
      holder.effects = kept;
    }
    for (const e of holder.effects) { delete e.ownership; delete e.folder; delete e.sort; cleanFlags(e, keep, report, where); cleanStats(e); if (typeof e.origin === "string" && /^(Scene|Combat|ChatMessage|User)\./.test(e.origin)) e.origin = null; }
  }
}

function restoreActor(doc, report, maxima = {}) {
  const r = doc.system?.resources; if (!r) return;
  const set = (path, value, label) => { const now = getPath(doc, path); if (now !== undefined && value !== undefined && value !== null && now !== value) { setPath(doc, path, value); report.reset.push({ what: label, from: now, to: value }); } };
  // The maximum is the one the system calculates on the live actor where it is given: several are derived, and their stored value is 0.
  const max = (key) => { const live = Number(maxima[key]); return Number.isFinite(live) && live > 0 ? live : r[key]?.max; };
  if (r.hp) { set("system.resources.hp.value", max("hp"), "Hit points"); set("system.resources.hp.temp", 0, "Temporary hit points"); }
  if (r.pp && Number(r.pp.locked) > 0) set("system.resources.pp.locked", 0, "Locked power points");
  if (r.pp) set("system.resources.pp.value", max("pp"), "Power points");
  if (r.ap) set("system.resources.ap.value", max("ap"), "Action points");
  if (r.reactions) set("system.resources.reactions.value", max("reactions"), "Reactions");
  if (r.conviction && Number(max("conviction")) > 0) set("system.resources.conviction.value", max("conviction"), "Conviction");
}

function restoreItem(item, report) {
  const defaults = ITEM_PLAY_STATE[item.type];
  if (defaults && item.system) for (const [k, v] of Object.entries(defaults)) if (k in item.system && item.system[k] !== v) { report.reset.push({ what: `${item.name}: ${k}`, from: item.system[k], to: v }); item.system[k] = v; }
  if (item.system && "usesValue" in item.system && Number(item.system.usesValue) !== 0) { report.reset.push({ what: `${item.name}: uses spent`, from: item.system.usesValue, to: 0 }); item.system.usesValue = 0; }
}

/**
 * An item published from a character's or creature's sheet leaves behind what belongs to its carrier:
 * how many, whether it is in use, its wear and spent charge, and what granted it. Applied whatever
 * "restored" says, because none of it is the item.
 */
function takeOffCarrier(item, report) {
  const s = item.system ?? {};
  const set = (holder, key, value, label) => { if (holder && key in holder && holder[key] !== value) { report.reset.push({ what: label, from: holder[key], to: value }); holder[key] = value; } };
  set(s, "quantity", item.type === "ammunition" && Number(s.batchSize) > 1 ? Number(s.batchSize) : 1, "Quantity");
  for (const [key, label] of [["equipped", "Equipped"], ["invested", "Invested"], ["stowed", "Stowed"], ["twoHandedGrip", "Two-handed grip"]]) set(s, key, false, label);
  if (Number(s.hp?.max) > 0) set(s.hp, "value", s.hp.max, "Item hit points");
  const flags = item.flags?.[SYSTEM_ID];
  const charge = Number(flags?.chargedItem?.maximumPP);
  if (flags?.chargedItem && Number.isFinite(charge)) set(s, "uses", charge, "Charge");
  else if (s.uses && typeof s.uses === "object" && Number(s.uses.max) > 0) set(s.uses, "value", s.uses.max, "Uses");
  if (flags) { delete flags.grantedBy; delete flags.rechargeBlockedUntil; delete flags.inside; }
  for (const e of item.effects ?? []) if (typeof e.origin === "string" && /^(Actor|Item)\./.test(e.origin)) e.origin = null;
}
/**
 * A scene keeps its map, levels, walls, lights, tiles, drawings, notes, sounds and regions.
 * It loses what belongs to the world it was in: tokens, whether it is active or in the navigation
 * bar, its playlist and journal, who drew a drawing, and any region behaviour that runs code.
 */
function cleanScene(doc, keep, report) {
  const out = { tokens: (doc.tokens ?? []).length, behaviours: [], regions: [], sounds: [], cleared: [], counts: {} };
  delete doc.tokens;
  for (const key of SCENE_WORLD_STATE) { if (doc[key] && !["active", "navigation", "navOrder"].includes(key)) out.cleared.push(key); delete doc[key]; }
  if (doc.fog && typeof doc.fog === "object") delete doc.fog.reset;
  // An aura or other region tied to a token goes with the token.
  doc.regions = (doc.regions ?? []).filter((r) => { const tied = r?.attachment?.token || r?.flags?.[SYSTEM_ID]?.auraRegion; if (tied) out.regions.push(r.name ?? "(region)"); return !tied; });
  for (const region of doc.regions) {
    const kept = [];
    for (const b of region.behaviors ?? []) { if (AUTOMATIC_BEHAVIOURS.includes(b?.type)) out.behaviours.push({ region: region.name ?? "(region)", type: b.type, name: b.name ?? "" }); else { delete b.ownership; cleanFlags(b, keep, report, "behaviour"); delete b._stats; kept.push(b); } }
    region.behaviors = kept;
  }
  // Sound files are not uploaded: a sound that uses the author's own file would be silent elsewhere.
  doc.sounds = (doc.sounds ?? []).filter((s) => { const ok = !s?.path || isBundled(s.path) || /^(https?:)?\/\//i.test(s.path); if (!ok) out.sounds.push(String(s.path).split("/").pop()); return ok; });
  out.modules = [...new Set(doc.sounds.map((s) => /^\/?modules\/([^/]+)\//.exec(decodeURI(String(s?.path ?? "")))?.[1]).filter(Boolean))];
  for (const note of doc.notes ?? []) { if (note.entryId || note.pageId) out.cleared.push("note"); note.entryId = null; note.pageId = null; }
  for (const list of SCENE_LISTS) {
    for (const x of doc[list] ?? []) { delete x.ownership; delete x.author; delete x.folder; cleanFlags(x, keep, report, list); cleanStats(x); }
    out.counts[list] = (doc[list] ?? []).length;
  }
  // A film as a map or tile cannot be uploaded; say so and leave the place empty, not a placeholder picture.
  out.media = [];
  walk(doc, (value, key) => { if (key === "src" && typeof value === "string" && MEDIA_RE.test(value) && !isBundled(value) && !/^(https?:)?\/\//i.test(value)) { out.media.push(value.split("/").pop()); return null; } return undefined; });
  out.cleared = [...new Set(out.cleared)];
  return out;
}

/**
 * @param {object} source          the document's stored data
 * @param {object} o
 * @param {"Actor"|"Item"|"JournalEntry"|"RollTable"|"Scene"|"Macro"} o.documentType
 * @param {"restored"|"asIs"} [o.state]       "restored" publishes an injured creature whole
 * @param {boolean} [o.gmNotes]               keep GM-only text
 * @param {boolean} [o.effects]               keep Active Effects
 * @param {boolean} [o.embeddedItems]         keep an actor's items
 * @param {string[]} [o.keepFlagScopes]       further module flag scopes to keep (active TRG modules)
 * @param {(type:string,id:string)=>({pack:string,id:string}|null)} [o.sharedFor]  a world document's shared entry, if it has one
 * @param {{pack:string,id:string}} [o.self]  this document's own shared entry
 * @param {{maxima?:object, hasPlayerOwner?:boolean, carried?:boolean}} [o.live]  what only the live document knows: calculated maximums, whether a player owns it, and whether an actor carries it (an item on a sheet)
 */
export function sanitise(source, { documentType, state = "restored", gmNotes = false, effects = true, embeddedItems = true, keepFlagScopes: extra = [], sharedFor = () => null, self = null, live = {} } = {}) {
  const doc = clone(source);
  const report = { reset: [], removedEffects: [], droppedFlags: new Set(), privateFields: [], privateKept: [], scripts: 0, scene: null, macro: null, worldLinks: [], remapped: [], compendiumLinks: [], itemsRemoved: 0, playerOwned: false, originalId: doc._id ?? null };
  const keep = keepFlagScopes(extra);
  report.playerOwned = typeof live.hasPlayerOwner === "boolean" ? live.hasPlayerOwner : Number(doc.ownership?.default ?? 0) >= 3;
  delete doc._id;
  cleanEmbedded(doc, keep, report, doc.name, state);
  if (!effects && Array.isArray(doc.effects)) doc.effects = [];

  if (documentType === "Actor") {
    if (!embeddedItems) { report.itemsRemoved = (doc.items ?? []).length; doc.items = []; }
    for (const item of doc.items ?? []) { cleanEmbedded(item, keep, report, item.name, state); if (!effects) item.effects = []; if (state === "restored") restoreItem(item, report); }
    if (state === "restored") restoreActor(doc, report, live.maxima ?? {});
    if (doc.prototypeToken) { cleanFlags(doc.prototypeToken, keep, report, "token"); doc.prototypeToken.actorLink = doc.type === "character" ? Boolean(doc.prototypeToken.actorLink) : false; }
  }
  if (documentType === "Item" && live.carried) takeOffCarrier(doc, report);
  if (documentType === "Item" && state === "restored") restoreItem(doc, report);
  if (documentType === "JournalEntry") for (const page of doc.pages ?? []) { delete page.ownership; cleanFlags(page, keep, report, page.name); cleanStats(page); }
  if (documentType === "Macro") {
    delete doc.author;
    report.macro = { type: doc.type, lines: String(doc.command ?? "").split("\n").length, characters: String(doc.command ?? "").length };
  }
  if (documentType === "Scene") report.scene = cleanScene(doc, keep, report);
  if (documentType === "RollTable") for (const result of doc.results ?? []) { cleanFlags(result, keep, report, "result"); cleanStats(result); }

  for (const path of PRIVATE_FIELDS) {
    const value = getPath(doc, path);
    if (typeof value !== "string" || !value.trim()) continue;
    if (gmNotes) report.privateKept.push(path); else { setPath(doc, path, ""); report.privateFields.push(path); }
  }

  // Every string: no executable markup, and world references either remapped to a shared entry or reported.
  walk(doc, (value, key, parent, path) => {
    if (typeof value !== "string" || value.length < 8) return undefined;
    // A macro's command is its content: it is shared exactly as written, and only reported on.
    if (documentType === "Macro" && path === "command") { for (const m of value.matchAll(new RegExp(WORLD_RE.source, "g"))) report.worldLinks.push({ ref: m[0], type: m[1], path }); return undefined; }
    let text = value;
    if (text.includes("<")) {
      const stripped = text.replace(SCRIPT_RE, "").replace(HANDLER_RE, "").replace(/javascript:/gi, "");
      if (stripped !== text) { report.scripts += 1; text = stripped; }
    }
    if (key !== "compendiumSource") for (const m of text.matchAll(COMPENDIUM_RE)) report.compendiumLinks.push({ uuid: m[0], pkg: m[1], pack: m[2], id: m[4], path });
    if (new RegExp(WORLD_RE.source).test(text)) {
      text = text.replace(WORLD_RE, (whole, type, id) => {
        const target = self && id === report.originalId ? self : sharedFor(type, id);
        if (target && ["Actor", "Item", "JournalEntry", "RollTable", "Scene", "Macro"].includes(type)) {
          const uuid = `Compendium.${packCollection(target.pack)}.${type}.${target.id}`;
          report.remapped.push({ from: whole, to: uuid, path }); return uuid;
        }
        report.worldLinks.push({ ref: whole, type, path }); return whole;
      });
    }
    return text === value ? undefined : text;
  });
  report.droppedFlags = [...report.droppedFlags].sort();
  return { document: doc, report };
}

/** A few plain facts about a document for the preview and the listing. Reads stored data only. */
export function summarise(source, documentType) {
  const items = documentType === "Actor" ? source.items ?? [] : [];
  const count = (type) => items.filter((i) => i.type === type).length;
  const effects = (source.effects ?? []).length + items.reduce((n, i) => n + (i.effects ?? []).length, 0);
  const traits = String(source.system?.details?.traits ?? source.system?.traits ?? "").split(/[,;]/).map((t) => t.trim()).filter(Boolean);
  const gm = source.system?.gm ?? {};
  return {
    items: items.length, spells: count("spell"), feats: count("feat"), abilities: count("ability"),
    equipment: items.filter((i) => ["weapon", "armour", "shield", "gear", "consumable", "ammunition"].includes(i.type)).length,
    effects, pages: (source.pages ?? []).length, results: (source.results ?? []).length, traits,
    levels: (source.levels ?? []).length, walls: (source.walls ?? []).length, lights: (source.lights ?? []).length, tiles: (source.tiles ?? []).length, drawings: (source.drawings ?? []).length,
    notes: (source.notes ?? []).length, sounds: (source.sounds ?? []).length, regions: (source.regions ?? []).length,
    lines: documentType === "Macro" ? String(source.command ?? "").split("\n").length : 0,
    source: String(source.system?.source ?? ""),
    storedLevel: Number(source.system?.identity?.level ?? source.system?.level ?? source.system?.itemLevel ?? 0) || 0,
    effectiveLevel: gm.challengeZero === true ? 0 : Number(gm.challenge) > 0 ? Number(gm.challenge) : null,
    designPoints: Number(gm.dp) || null
  };
}
