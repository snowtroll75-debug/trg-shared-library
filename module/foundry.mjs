/**
 * The Foundry side of publishing and synchronisation: the adapters the pure engines are given,
 * and the flows that tie them to a Gamesmaster's click. Everything here writes shared compendia,
 * this module's own flags and settings, and nothing else in the world.
 */
import { ASSET_ROOT, MODULE_ID, SHARED_PACKS, SYSTEM_ID, KNOWN_SOURCEBOOKS, packCollection } from "./constants.mjs";
import { getSetting, setSetting } from "./settings.mjs";
import { library } from "./library.mjs";
import { Publisher, PublishQueue, isOfflineError } from "./publish.mjs";
import { SyncEngine, JobLock, describeChanges } from "./sync.mjs";
import { sha256Hex } from "./ids.mjs";
import { LibraryError, log, redact } from "./log.mjs";
import { linkOf, entryOf, isSharedPackDoc, isCarried } from "./links.mjs";
export { linkOf, entryOf, isSharedPackDoc };

const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif" };
const FilePickerClass = () => foundry.applications.apps.FilePicker.implementation;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const sharedPack = (key) => game.packs.get(packCollection(key)) ?? null;

class PackAdapter {
  #unlocked = new Set();
  async localIndex() {
    const map = new Map();
    for (const spec of SHARED_PACKS) {
      const pack = sharedPack(spec.key); if (!pack) continue;
      const f = `flags.${MODULE_ID}.entry`;
      const index = await pack.getIndex({ fields: [`${f}.id`, `${f}.blobSha`, `${f}.revision`, `${f}.incomplete`, `${f}.author`, `${f}.version`, `${f}.unresolved`, `${f}.updated`] });
      for (const row of index) { const e = row.flags?.[MODULE_ID]?.entry; if (e?.id) map.set(e.id, { pack: spec.key, blobSha: e.blobSha, revision: e.revision, version: e.version, incomplete: e.incomplete === true, name: row.name, author: e.author, unresolved: e.unresolved ?? 0, updated: e.updated, type: row.type ?? null, documentType: spec.type }); }
    }
    return map;
  }
  async #pack(key) {
    const pack = sharedPack(key);
    if (!pack) throw new LibraryError("packs.missing", `The shared compendium for "${key}" does not exist in this world.`, { recovery: "Open the setup wizard and run the Shared compendia step." });
    if (pack.locked) { await pack.configure({ locked: false }); this.#unlocked.add(key); }
    return pack;
  }
  async write(key, docs) {
    const pack = await this.#pack(key); const cls = pack.documentClass;
    const existing = docs.map((d) => d._id).filter((id) => pack.index.has(id));
    const options = { pack: pack.collection, trgSharedLibrarySync: true, render: false };
    if (existing.length) await cls.deleteDocuments(existing, options);
    await cls.createDocuments(docs, { ...options, keepId: true, keepEmbeddedIds: true });
  }
  async remove(key, ids) {
    const pack = await this.#pack(key);
    const present = ids.filter((id) => pack.index.has(id));
    if (present.length) await pack.documentClass.deleteDocuments(present, { pack: pack.collection, trgSharedLibrarySync: true, render: false });
  }
  async open() { this.#unlocked.clear(); }
  /** Lock again every compendium this run unlocked, whatever happened. */
  async close() {
    for (const key of this.#unlocked) { try { await sharedPack(key)?.configure({ locked: true }); } catch (error) { log.warn(`could not re-lock ${key}`, error); } }
    this.#unlocked.clear();
  }
}

class AssetAdapter {
  #known = null; #ready = false;
  async list() {
    try { const listing = await FilePickerClass().browse("data", ASSET_ROOT); this.#known = new Set(listing.files.map((f) => decodeURIComponent(f).split("/").pop().split(".")[0])); this.#ready = true; }
    catch { this.#known = new Set(); }
    return new Set(this.#known);
  }
  async #ensureFolder() {
    if (this.#ready) return;
    const FP = FilePickerClass(); let path = "";
    for (const part of ASSET_ROOT.split("/")) { path = path ? `${path}/${part}` : part; try { await FP.createDirectory("data", path, {}); } catch (error) { if (!/EEXIST|exist/i.test(String(error?.message ?? error))) log.debug(`folder ${path}: ${error?.message ?? error}`); } }
    this.#ready = true;
  }
  async store(sha, ext, bytes) {
    await this.#ensureFolder();
    const file = new File([bytes], `${sha}.${ext}`, { type: MIME[ext] ?? "application/octet-stream" });
    const result = await FilePickerClass().upload("data", ASSET_ROOT, file, {}, { notify: false });
    if (!result?.path) throw new LibraryError("asset.store", "Foundry did not store the picture.");
    this.#known?.add(sha);
  }
}

/** A file in Foundry's data folder, as bytes; null when it is not there. Used to read custom artwork for upload. */
export async function readLocalFile(path) {
  try {
    const response = await fetch(foundry.utils.getRoute(encodeURI(path)), { cache: "no-store" });
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch { return null; }
}

export function liveModules() {
  const known = new Set(KNOWN_SOURCEBOOKS.map((b) => b.id));
  return [...game.modules.values()].filter((m) => m.id !== MODULE_ID).map((m) => ({ id: m.id, title: m.title, version: m.version, active: m.active, trg: known.has(m.id) || [...(m.relationships?.systems ?? [])].some((s) => s.id === SYSTEM_ID) }));
}
export function environment() {
  return {
    system: { id: game.system.id, version: game.system.version },
    modules: new Map(liveModules().map((m) => [m.id, m])),
    hasCompendium: (dep) => { const pack = game.packs.get(`${dep.package}.${dep.pack}`); return pack ? pack.index.has(dep.id) : false; }
  };
}
/** A world document's shared entry, if it is linked to one. */
function sharedFor(type, id) {
  const link = linkOf(game.collections.get(type)?.get(id));
  return link?.id && link.pack ? { pack: link.pack, id: link.id } : null;
}

let extra = null;
/** Publisher, sync engine, queue and lock, built once on top of Stage 1's services. */
export function services() {
  const base = library();
  if (extra) return { ...base, ...extra };
  const session = () => base.auth.session();
  const author = { get login() { return session().login; }, get id() { return session().id ?? null; }, get name() { return getSetting("contributorName") || session().name || session().login; } };
  const publisher = new Publisher({
    github: base.github, author,
    context: { get system() { return { id: game.system.id, version: game.system.version }; }, get modules() { return liveModules(); }, sharedFor, get repository() { return `${getSetting("repoOwner")}/${getSetting("repoName")}`; } },
    io: { read: readLocalFile, hash: (bytes) => sha256Hex(bytes) },
    // Mechanical validation of exactly what is about to be published. Unusable content stops here whatever started the publication
    // (the window, a bulk run, the offline queue); the verdict and any accepted deviations are stored with the entry.
    validate: async (entry, request) => {
      const live = await import("./validate-live.mjs");
      if (!live.validationEnabled()) return null;
      const { summary, record } = live.validateData(entry.document, { documentName: entry.documentType, acknowledged: request?.acknowledged ?? [] });
      if (!summary.usable) { const first = summary.findings.find((f) => f.severity === "critical"); throw new LibraryError("validation.critical", `"${entry.name}" cannot be published: ${first?.title ?? "it failed validation"}.`, { recovery: "Open Validate on the document to see what is wrong." }); }
      return record;
    }
  });
  const lock = new JobLock({ read: () => { const v = getSetting("jobLock"); return v?.owner ? v : null; }, write: (v) => setSetting("jobLock", v ?? {}), owner: `${game.userId}.${foundry.utils.randomID(6)}`, settle: () => wait(250 + Math.random() * 350) });
  lock.by = game.user.name;
  const packs = new PackAdapter(); const assets = new AssetAdapter();
  const sync = new SyncEngine({
    github: base.github, packs, assets, lock, environment, pause: () => wait(0),
    settings: () => ({ downloadNew: getSetting("downloadNew"), applyUpdates: getSetting("applyApprovedUpdates"), localDeletion: getSetting("localDeletion"), downloadArtwork: getSetting("downloadArtwork"), dependencyChecks: getSetting("dependencyChecks") })
  });
  const queue = new PublishQueue({ read: () => getSetting("publishQueue"), write: (v) => setSetting("publishQueue", v) });
  extra = { publisher, sync, queue, lock, packs, assets, state: { lastCheck: null, lastResult: null, progress: null, abort: null, dismissed: null, listeners: new Set() } };
  return { ...base, ...extra };
}
function changed() { for (const fn of services().state.listeners) { try { fn(); } catch { /* a closed window */ } } }
export const onStateChange = (fn) => { services().state.listeners.add(fn); return () => services().state.listeners.delete(fn); };

async function recordHistory(kind, result) {
  const row = { at: result.at ?? new Date().toISOString(), kind, by: game.user.name, ok: result.ok !== false, added: result.added?.length ?? 0, updated: result.updated?.length ?? 0, removed: result.removed?.length ?? 0, failed: result.failed?.length ?? 0, unresolved: result.unresolved ?? 0, ms: result.ms ?? null, requests: result.requests ?? null, note: redact(result.stopped ?? result.note ?? (result.cancelled ? "Cancelled." : "")) };
  try { await setSetting("syncHistory", [row, ...(getSetting("syncHistory") ?? [])].slice(0, 25)); } catch (error) { log.warn("history not recorded", error); }
}

/** Run a synchronisation and record it. Never throws; the result says what happened. */
export async function runSync({ filter = {}, includeHeld = false, kind = "manual", quiet = false } = {}) {
  const s = services();
  const abort = new AbortController(); s.state.abort = abort; s.state.progress = { done: 0, total: 0, label: "" }; changed();
  const result = await s.sync.run({ filter, includeHeld, signal: abort.signal, onProgress: (p) => { s.state.progress = p; changed(); } });
  s.state.abort = null; s.state.progress = null;
  if (!result.busy) { s.state.lastResult = result; s.state.lastCheck = null; s.state.remoteStale = true; await recordHistory(kind, result); }
  changed();
  if (!quiet && getSetting("notifications")) {
    if (result.busy) ui.notifications.warn(result.reason);
    else if (!result.ok) ui.notifications.warn(`${game.i18n.localize("TRGSL.sync.stopped")} ${result.stopped} ${result.recovery ?? ""}`);
    else if (result.summary) ui.notifications.info(`${game.i18n.localize("TRGSL.sync.done")} ${result.summary}`);
    else if (kind === "manual") ui.notifications.info(game.i18n.localize("TRGSL.sync.upToDate"));
  }
  return result;
}
export function cancelSync() { services().state.abort?.abort(); }

/** Look for changes without downloading. Returns null when it could not look (offline, signed out). */
export async function checkForChanges() {
  const s = services();
  try { const check = await s.sync.check(); s.state.lastCheck = { at: new Date().toISOString(), plan: check.plan, treeSha: check.treeSha ?? null }; changed(); return s.state.lastCheck; }
  catch (error) { log.debug(`check failed: ${error.message}`); s.state.lastCheck = { at: new Date().toISOString(), error: error.message, code: error.code }; changed(); return null; }
}

function sourceOf(doc) { const data = doc.toObject(); data._id = doc.id; return data; }
/** What only the live document knows and the serialiser needs: calculated maximums, and whether a player owns it. */
export function liveState(doc) {
  const r = doc.system?.resources ?? {}; const maxima = {};
  for (const key of ["hp", "pp", "ap", "reactions", "conviction"]) if (Number.isFinite(Number(r[key]?.max))) maxima[key] = Number(r[key].max);
  // A carried item is shared as the thing itself, so who carries it does not matter.
  const carried = isCarried(doc);
  return { maxima, carried, hasPlayerOwner: !carried && Boolean(doc.hasPlayerOwner) };
}
/** What only the live document knows: its derived level. */
export function liveMeta(doc) {
  const sys = doc.system ?? {}; const gm = sys.gm ?? {};
  const level = Number(sys.identity?.level ?? sys.level ?? sys.itemLevel ?? 0) || null;
  return { level, effectiveLevel: doc.documentName !== "Actor" ? null : gm.challengeZero === true ? 0 : Number(gm.challenge) > 0 ? Number(gm.challenge) : level, designPoints: doc.documentName === "Actor" ? Number(gm.dp) || null : null };
}

/**
 * Publish. `items` are { doc, pack, mode, id?, baseRevision?, parent?, meta, options }.
 * Offline: the requests are queued and retried when the connection returns.
 * @returns {{ok:boolean, queued?:boolean, result?:object, error?:Error}}
 */
export async function publishDocuments(items, { fromQueue = false } = {}) {
  const s = services();
  const requests = items.map((i) => ({ source: sourceOf(i.doc), documentType: i.doc.documentName, pack: i.pack, mode: i.mode, id: i.id ?? undefined, baseRevision: i.baseRevision ?? undefined, force: i.force === true, parent: i.parent ?? null, meta: { ...liveMeta(i.doc), ...i.meta }, options: i.options, live: liveState(i.doc), acknowledged: i.doc.flags?.[MODULE_ID]?.validation?.acknowledged ?? [] }));
  try {
    const result = await s.publisher.publish(requests);
    for (const [n, item] of items.entries()) {
      const done = result.published.find((p) => p.id === requests[n].id); if (!done) continue;
      const link = { id: done.id, pack: done.pack, revision: done.revision, version: done.version, checksum: done.checksum, role: item.mode === "variant" ? "variant" : linkOf(item.doc)?.role === "variant" ? "variant" : "source", author: s.auth.session().login, at: new Date().toISOString() };
      if (!item.doc.pack) await item.doc.update({ [`flags.${MODULE_ID}`]: { link, draft: null } }, { render: false, trgSharedLibrarySync: true }).catch((error) => log.warn("the document was published but its link could not be recorded", error));
      await s.queue.remove(item.doc.uuid);
    }
    s.state.remoteStale = true;
    if (result.published.length) await runSync({ filter: { ids: result.published.map((p) => p.id) }, includeHeld: true, kind: "publish", quiet: true });
    changed();
    return { ok: true, result };
  } catch (error) {
    if (isOfflineError(error) && !fromQueue) {
      for (const [n, item] of items.entries()) await s.queue.add({ uuid: item.doc.uuid, name: item.doc.name, documentType: item.doc.documentName, pack: item.pack, mode: item.mode, id: requests[n].id ?? null, baseRevision: item.baseRevision ?? null, parent: item.parent ?? null, meta: item.meta, options: item.options, by: game.user.name });
      changed();
      return { ok: false, queued: true, error };
    }
    log.warn(`publication failed: ${error.message}`);
    return { ok: false, error };
  }
}

/** Submit a world document as a proposed update to the shared entry it is linked to. Nothing in the entry changes until it is approved. */
export async function proposeUpdate({ doc, meta, options }) {
  const s = services(); const link = linkOf(doc);
  try {
    const out = await s.publisher.propose({ source: sourceOf(doc), documentType: doc.documentName, pack: link.pack, id: link.id, meta: { ...liveMeta(doc), ...meta }, options, live: liveState(doc) });
    s.state.remoteStale = true; changed(); return { ok: true, result: out };
  } catch (error) { log.warn(`proposal failed: ${error.message}`); return { ok: false, error }; }
}

/** Upload what was queued while offline. Each item is rebuilt from its document and checked against the library first. */
export async function processQueue() {
  const s = services(); const report = { sent: 0, waiting: 0, review: 0 };
  for (const item of s.queue.list()) {
    if (item.needsReview) { report.review += 1; continue; }
    const doc = await fromUuid(item.uuid).catch(() => null);
    if (!doc) { await s.queue.fail(item.uuid, "The document no longer exists in this world.", { needsReview: true }); report.review += 1; continue; }
    const out = await publishDocuments([{ doc, pack: item.pack, mode: item.mode, id: item.id ?? undefined, baseRevision: item.baseRevision ?? undefined, parent: item.parent, meta: item.meta, options: item.options }], { fromQueue: true });
    if (out.ok) { report.sent += 1; continue; }
    if (isOfflineError(out.error)) { report.waiting += 1; break; }
    await s.queue.fail(item.uuid, out.error, { needsReview: true }); if (out.error?.code === "publish.conflict") report.conflicts = (report.conflicts ?? 0) + 1; report.review += 1;
  }
  if (report.sent && getSetting("notifications")) ui.notifications.info(game.i18n.format("TRGSL.queue.sent", { n: report.sent }));
  if (report.review && getSetting("notifications")) ui.notifications.warn(game.i18n.format("TRGSL.queue.review", { n: report.review }));
  changed();
  return report;
}

/**
 * The automatic check (GM login, the timer, reconnection). Downloads by itself when the settings
 * allow and no combat is running; otherwise tells the Gamesmaster what is waiting and asks.
 */
export async function autoCheck(reason) {
  const s = services();
  if (!getSetting("enabled") || !getSetting("setupComplete") || s.auth.session().state !== "signedIn" || s.sync.running) return null;
  if (s.queue.list().some((q) => !q.needsReview)) await processQueue();
  const check = await checkForChanges(); if (!check?.plan) return null;
  // Proposals waiting for this Gamesmaster, and decisions on their own, are announced once each.
  import("./local.mjs").then((m) => m.announceProposals()).catch((error) => log.debug(`proposals not checked: ${error.message}`));
  const { plan } = check; const waiting = plan.changes + plan.pending;
  if (!waiting) return check;
  const inCombat = Boolean(game.combat?.started);
  if (getSetting("autoSync") && plan.changes && !inCombat) {
    const result = await runSync({ kind: reason, quiet: true });
    if (result.ok && (result.summary || result.held.length)) offerChanges({ downloaded: result, held: result.held });
    else if (!result.ok && !result.busy && getSetting("notifications")) ui.notifications.warn(`${game.i18n.localize("TRGSL.sync.stopped")} ${result.stopped}`);
    return check;
  }
  if (s.state.dismissed === check.treeSha) return check;
  offerChanges({ plan, treeSha: check.treeSha, inCombat });
  return check;
}

let offerOpen = false;
/** "New shared content is available …" with View Changes, Synchronise All and Later. */
async function offerChanges({ plan = null, downloaded = null, held = [], treeSha = null, inCombat = false }) {
  if (offerOpen || !getSetting("notifications")) return;
  offerOpen = true;
  try {
    const esc = foundry.utils.escapeHTML ?? ((t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])));
    let heading; let text; const buttons = [{ action: "view", label: game.i18n.localize("TRGSL.offer.view"), icon: "fa-solid fa-list" }];
    if (downloaded) {
      heading = game.i18n.localize("TRGSL.offer.downloaded"); text = downloaded.summary || "";
      if (held.length) { text += ` ${game.i18n.format("TRGSL.offer.held", { n: held.length })}`; buttons.push({ action: "all", label: game.i18n.localize("TRGSL.offer.syncAll"), icon: "fa-solid fa-rotate" }); }
      buttons.push({ action: "later", label: game.i18n.localize("TRGSL.offer.ok"), default: true });
    } else {
      heading = game.i18n.localize("TRGSL.offer.available");
      text = describeChanges({ added: [...plan.add, ...plan.heldNew], updated: [...plan.update, ...plan.heldUpdates], removed: plan.remove });
      if (inCombat) text += ` ${game.i18n.localize("TRGSL.offer.combat")}`;
      buttons.push({ action: "all", label: game.i18n.localize("TRGSL.offer.syncAll"), icon: "fa-solid fa-rotate", default: true }, { action: "later", label: game.i18n.localize("TRGSL.offer.later") });
    }
    const choice = await foundry.applications.api.DialogV2.wait({ window: { title: "TRG Prime – Shared Library", icon: "fa-solid fa-book-atlas" }, classes: ["trgsl", "trgsl-dialog"], position: { width: 460 }, content: `<p><strong>${esc(heading)}</strong></p><p>${esc(text)}</p>`, buttons, rejectClose: false });
    if (choice === "view") (await import("./dashboard.mjs")).openDashboard("updates");
    else if (choice === "all") await runSync({ includeHeld: true, kind: "manual" });
    else if (treeSha) services().state.dismissed = treeSha;
  } finally { offerOpen = false; }
}

let timer = null;
/** Start the automatic checks for this Gamesmaster's client. Only the active GM runs the timer, so a world never has two. */
export function startScheduler() {
  if (timer) clearInterval(timer);
  const minutes = Math.min(240, Math.max(5, Number(getSetting("syncMinutes")) || 15));
  timer = setInterval(() => { if (game.users.activeGM?.isSelf && globalThis.navigator?.onLine !== false) autoCheck("scheduled"); }, minutes * 60_000);
  globalThis.addEventListener?.("online", () => { changed(); if (game.users.activeGM?.isSelf) setTimeout(() => autoCheck("reconnected"), 3000); });
  globalThis.addEventListener?.("offline", () => changed());
}

/** A shared compendium entry by shared ID. */
export async function sharedDocument(link) {
  const pack = sharedPack(link.pack); if (!pack) return null;
  if (pack.index.has(link.id)) return pack.getDocument(link.id);
  for (const spec of SHARED_PACKS) { const p = sharedPack(spec.key); if (p?.index.has(link.id)) return p.getDocument(link.id); }
  return null;
}
