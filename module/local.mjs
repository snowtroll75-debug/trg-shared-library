/**
 * Stage 3 on the Foundry side: what the library looks like right now (roles, index, proposals),
 * and everything that touches a document in the Gamesmaster's own world. A world document is only
 * ever changed by an action the Gamesmaster chose, after a backup, and never by synchronisation.
 */
import { ASSET_ROOT, MODULE_ID, SHARED_PACKS } from "./constants.mjs";
import { getSetting, setSetting } from "./settings.mjs";
import { clone, canonical } from "./ids.mjs";
import { parseAssetPath } from "./schema.mjs";
import { sanitise } from "./serialise.mjs";
import { localiseImages, prepareAssets } from "./assets.mjs";
import { sha256Hex } from "./ids.mjs";
import { diffDocuments } from "./diff.mjs";
import { administratorsOf, can, roleOf } from "./roles.mjs";
import { planUpdate, resolveDeletes } from "./apply-plan.mjs";
import { services, environment, liveState, linkOf, entryOf, sharedPack, runSync, readLocalFile } from "./foundry.mjs";
import { LibraryError, log } from "./log.mjs";

const FilePickerClass = () => foundry.applications.apps.FilePicker.implementation;
const COLLECTIONS = ["Actor", "Item", "JournalEntry", "RollTable", "Scene", "Macro"];

let view = null; const proposalCache = new Map();
/** Feedback and review records by blob SHA: a record is read once and again only when it changes. */
const recordCache = new Map();
/** The library as it stands, cached for the dashboard. `force` reads it again. Never throws: `error` says why it could not be read. */
export async function remoteView({ force = false } = {}) {
  const s = services();
  // Anything this client publishes or synchronises marks the cached view as out of date.
  if (view && !force && !s.state.remoteStale && Date.now() - view.at < 60_000) return view;
  s.state.remoteStale = false;
  try {
    const remote = await s.publisher.remote();
    const proposals = [];
    for (const p of remote.proposals) {
      if (!proposalCache.has(p.sha)) { const full = await s.github.json(p.path, remote.head).catch(() => null); if (full) proposalCache.set(p.sha, { id: full.id, entry: full.entry, name: full.name, by: full.by, byName: full.byName ?? full.by, date: full.date, status: full.status, notes: full.notes ?? "", baseRevision: full.baseRevision, changes: full.changes ?? null, decidedBy: full.decidedBy ?? null, decidedAt: full.decidedAt ?? null, reason: full.reason ?? "" }); }
      if (proposalCache.has(p.sha)) proposals.push(proposalCache.get(p.sha));
    }
    const feedback = []; const reviews = new Map();
    for (const f of [...remote.feedback, ...remote.reviews]) {
      if (!recordCache.has(f.sha)) { const full = await s.github.json(f.path, remote.head).catch(() => null); if (full) recordCache.set(f.sha, full); }
      const full = recordCache.get(f.sha); if (!full) continue;
      if (f.id) feedback.push(full); else reviews.set(f.entry, full);
    }
    view = { ok: true, at: Date.now(), head: remote.head, index: remote.index, feedback, reviews, role: remote.role, me: remote.me, manifest: remote.manifest, contributors: remote.contributors, administrators: administratorsOf(remote.manifest), proposals, archived: remote.archived, entries: remote.entries, assets: remote.assets, byPath: remote.byPath, snapshots: remote.snapshots };
  } catch (error) {
    log.debug(`library not read: ${error.message}`);
    view = { ok: false, at: Date.now(), error: error.message, feedback: view?.feedback ?? [], reviews: view?.reviews ?? new Map(), recovery: error.recovery ?? "", index: view?.index ?? { entries: {}, assets: {} }, role: view?.role ?? "viewer", me: String(s.auth.session().login ?? "").toLowerCase(), contributors: view?.contributors ?? new Map(), administrators: view?.administrators ?? [], proposals: view?.proposals ?? [], archived: view?.archived ?? new Map(), entries: view?.entries ?? new Map(), stale: Boolean(view?.ok || view?.stale) };
  }
  return view;
}
export const forgetRemoteView = () => { view = null; };
/** May the signed-in Gamesmaster do this to this index row? Uses the last view of the library; the publisher checks again against the live one. */
export function allowed(action, row = null) {
  if (!view) return false;
  return can(view.role, action, { owner: row ? String(row.owner ?? row.author ?? row.by ?? "").toLowerCase() === view.me : false });
}
export const roleNow = () => view?.role ?? null;
export const roleOfLogin = (login) => (view ? roleOf(login, view.contributors, view.manifest) : "viewer");

export const favourites = () => new Set(getSetting("favourites") ?? []);
export async function toggleFavourite(id) { const f = favourites(); if (f.has(id)) f.delete(id); else f.add(id); await setSetting("favourites", [...f]); return f.has(id); }

/** Every world document that is linked to a shared entry, or holds a saved draft. */
export function linkedWorldDocuments() {
  const out = [];
  for (const type of COLLECTIONS) for (const doc of game.collections.get(type) ?? []) { const link = linkOf(doc); const draft = doc.flags?.[MODULE_ID]?.draft ?? null; if (link || draft) out.push({ doc, link, draft }); }
  return out;
}

/** The document as it would be published now (sanitised, restored, this module's data removed). */
export function publishable(doc, link = linkOf(doc)) {
  const env = environment();
  return sanitise(Object.assign(doc.toObject(), { _id: doc.id }), { documentType: doc.documentName, keepFlagScopes: [...env.modules.values()].filter((m) => m.active && m.trg).map((m) => m.id), gmNotes: getSetting("includeGmNotes"), self: link ? { pack: link.pack, id: link.id } : null, live: liveState(doc) }).document;
}

/**
 * The same, with pictures named the way the library names them (by checksum), so that the author's
 * own picture path and the library's stored copy of it compare as the same picture. Uploads nothing.
 */
export async function publishableForComparison(doc, link = linkOf(doc)) {
  const document = publishable(doc, link);
  const v = await remoteView();
  await prepareAssets(document, doc.documentName, { include: {}, read: readLocalFile, hash: (b) => sha256Hex(b), existing: v.assets ?? new Map() });
  return document;
}

/**
 * What kind of thing a world document is, in the brief's terms:
 * "source" (you published it), "variant" (you published it as a variant), "copy" (an unchanged
 * Local Campaign Copy), "modified" (a Locally Modified Copy). `behind` when the library has a newer revision.
 */
export async function copyState(doc) {
  const link = linkOf(doc); if (!link) return { kind: "none" };
  const pack = sharedPack(link.pack); const shared = pack?.index.has(link.id) ? await pack.getDocument(link.id) : null;
  const entry = entryOf(shared);
  const behind = Boolean(entry && entry.revision > link.revision);
  if (link.role === "source" || link.role === "variant") return { kind: link.role, behind, revision: link.revision, latest: entry?.revision ?? null };
  let differences = null;
  if (shared && !behind) differences = diffDocuments(await publishableForComparison(doc, link), cleanShared(shared)).length;
  return { kind: differences ? "modified" : "copy", behind, differences, revision: link.revision, latest: entry?.revision ?? null };
}
function cleanShared(shared) {
  let data = clone(shared.toObject()); delete data._id; delete data.ownership; delete data.folder; delete data.sort; if (data.flags) delete data.flags[MODULE_ID];
  // Foundry fills a stored scene or macro with defaults the library never carries (an empty token list, "not active", the user who made it). Take them out the same way they are taken out of the world copy.
  if (shared.documentName === "Scene" || shared.documentName === "Macro") data = sanitise(data, { documentType: shared.documentName, keepFlagScopes: Object.keys(data.flags ?? {}) }).document;
  return data;
}

/** Make sure an entry's custom artwork is on this PC, then return its document with local picture paths. */
export async function materialise(entry) {
  const s = services(); const local = await s.assets.list(); const v = await remoteView();
  const listed = new Map(); for (const [sha, path] of v.assets ?? []) { const a = parseAssetPath(path); const f = v.byPath?.get(path); if (a && f) listed.set(sha, { ...a, sha: f.sha }); }
  for (const asset of entry.assets ?? []) { if (local.has(asset.sha256)) continue; try { await s.sync.fetchAsset(asset, listed); local.add(asset.sha256); } catch (error) { log.warn(`a picture for "${entry.name}" could not be fetched: ${error.message}`); } }
  const document = clone(entry.document); const { missing } = localiseImages(document, entry.documentType, local);
  return { document, missing };
}

/** Import a revision of an entry (the current one, or an older one) into the world as an independent copy. */
export async function importRevision(id, revision = null) {
  const s = services(); const entry = await s.publisher.revision(id, revision);
  const { document } = await materialise(entry);
  document.flags = { ...(document.flags ?? {}), [MODULE_ID]: { link: { id: entry.id, pack: entry.pack, revision: entry.revision, version: entry.version, checksum: entry.checksum, author: entry.author.login, role: "copy", at: new Date().toISOString() } } };
  const cls = getDocumentClass(entry.documentType);
  return cls.create(document, { keepEmbeddedIds: true, trgSharedLibrarySync: true });
}

/** Save a document's present state to this PC before it is changed. Returns the file's path. */
export async function backupDocument(doc) {
  const folder = `${ASSET_ROOT.split("/")[0]}/backups`; const FP = FilePickerClass();
  let path = ""; for (const part of folder.split("/")) { path = path ? `${path}/${part}` : part; try { await FP.createDirectory("data", path, {}); } catch { /* exists */ } }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = `${doc.documentName.toLowerCase()}-${doc.id}-${stamp}.json`;
  const body = JSON.stringify({ format: "trg-shared-backup", world: game.world.id, uuid: doc.uuid, name: doc.name, date: new Date().toISOString(), document: doc.toObject() }, null, 1);
  const result = await FP.upload("data", folder, new File([body], name, { type: "application/json" }), {}, { notify: false });
  if (!result?.path) throw new LibraryError("backup.failed", "The backup could not be written, so the document was not changed.");
  return result.path;
}

/**
 * Change a world document to `target` (document data from the library or from a merge). Called only
 * from an action the Gamesmaster confirmed. Backs the document up first; keeps its world ID,
 * ownership, folder and current play state (hit points, uses, prepared spells); matches embedded
 * items and effects by ID so nothing that is unchanged is recreated.
 */
export async function applyToDocument(doc, target, { link = null } = {}) {
  if (doc.pack) throw new LibraryError("local.pack", "Only a document in your world can be updated this way.");
  const backup = await backupDocument(doc);
  const local = await services().assets.list();
  const data = clone(target); localiseImages(data, doc.documentName, local);
  const plan = planUpdate(doc.toObject(), data, doc.documentName);
  // An ordinary merging update of a patch. Never `recursive: false`: see apply-plan.mjs for why.
  const Forced = foundry.data?.operators?.ForcedDeletion;
  const real = (value) => resolveDeletes(value, (key) => (Forced ? [key, new Forced()] : [`-=${key}`, null]));
  const options = { trgSharedLibrarySync: true };
  if (Object.keys(plan.update).length) await doc.update(real(plan.update), options);
  const carryOut = async (parent, list) => {
    if (list.remove.length) await parent.deleteEmbeddedDocuments(list.type, list.remove, options);
    if (list.change.length) await parent.updateEmbeddedDocuments(list.type, list.change.map(real), options);
    if (list.create.length) await parent.createEmbeddedDocuments(list.type, list.create, { keepId: true, keepEmbeddedIds: true, trgSharedLibrarySync: true });
    for (const inner of list.nested ?? []) { const child = parent[inner.collection ?? "items"]?.get(inner.parentId); if (child) await carryOut(child, inner); }
  };
  const counts = {};
  for (const list of plan.lists) { await carryOut(doc, list); counts[list.key] = { removed: list.remove.length, changed: list.change.length, created: list.create.length }; }
  if (link) await doc.update({ [`flags.${MODULE_ID}.link`]: { ...linkOf(doc), ...link, at: new Date().toISOString() } }, { render: false, trgSharedLibrarySync: true });
  return { backup, fields: Object.keys(plan.update), counts };
}

/** Base, local and library versions of a linked world document, for the comparison window. */
export async function threeVersions(doc) {
  const link = linkOf(doc); if (!link) throw new LibraryError("local.unlinked", "This document is not linked to a shared entry.");
  const s = services(); const remote = await s.publisher.remote();
  const current = await s.publisher.revision(link.id, null, remote);
  let base = current;
  if (current.revision !== link.revision) { try { base = await s.publisher.revision(link.id, link.revision, remote); } catch (error) { if (error.code !== "history.missing") throw error; base = null; } }
  return { link, remote: current, base, local: await publishableForComparison(doc, link), localRaw: publishable(doc, link), noBase: !base, role: remote.role, mine: String(current.owner ?? current.author.login).toLowerCase() === remote.me };
}

/** After anything that changed the library: read it again and bring the affected entries into this world's compendia. */
export async function afterLibraryChange(ids = null) {
  forgetRemoteView();
  await runSync({ filter: ids ? { ids } : {}, includeHeld: true, kind: "publish", quiet: true });
  return remoteView({ force: true });
}

/**
 * Tell the Gamesmaster about proposals: ones waiting for their decision, and decisions on their own.
 * Each is announced once per browser.
 */
export async function announceProposals() {
  const v = await remoteView(); if (!v.ok || !getSetting("notifications")) return { waiting: 0, decided: 0 };
  const seen = { ...(getSetting("proposalsSeen") ?? {}) }; let waiting = 0; let decided = 0; const lines = [];
  for (const p of v.proposals) {
    const row = v.index.entries?.[p.entry]; const mine = String(p.by).toLowerCase() === v.me;
    const key = `${p.id}:${p.status}`; if (seen[p.id] === key) continue;
    if (p.status === "pending" && !mine && can(v.role, "decideProposal", { owner: String(row?.owner ?? "").toLowerCase() === v.me })) { waiting += 1; seen[p.id] = key; }
    else if (mine && p.status !== "pending" && p.status !== "withdrawn") { decided += 1; lines.push(game.i18n.format(`TRGSL.proposal.notice.${p.status}`, { name: p.name, by: p.decidedBy ?? "" })); seen[p.id] = key; }
    else seen[p.id] = key;
  }
  if (waiting) ui.notifications.info(game.i18n.format("TRGSL.proposal.notice.waiting", { n: waiting }));
  for (const line of lines) ui.notifications.info(line);
  if (waiting || decided) await setSetting("proposalsSeen", seen);
  return { waiting, decided };
}

export const packLabel = (key) => SHARED_PACKS.find((p) => p.key === key)?.label.replace(/^Shared /, "") ?? key;
