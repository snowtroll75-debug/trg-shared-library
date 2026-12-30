/**
 * Synchronisation: the library's files → this world's shared compendia.
 *
 * One tree request lists every file with its content hash, so only what changed is downloaded.
 * Each entry is validated (schema, checksum, file name) before anything is written, and is applied
 * on its own: an interrupted run leaves every applied entry complete and the rest for next time.
 * The engine never touches world actors, items or scenes; it writes shared compendia only, through
 * the adapters it is given, which is also what lets it run under Node tests.
 */
import { MODULE_ID } from "./constants.mjs";
import { base64ToBytes, clone, sha256Hex } from "./ids.mjs";
import { packByKey, parseAssetPath, parseEntryPath, validateEntry, MANIFEST_PATH, checkManifest } from "./schema.mjs";
import { localiseImages, looksLikeImage } from "./assets.mjs";
import { classifyDependencies } from "./dependencies.mjs";
import { LibraryError, log } from "./log.mjs";

const NOUNS = { scenes: ["scene", "scenes"], macros: ["macro", "macros"], pcs: ["player character", "player characters"], npcs: ["NPC", "NPCs"], bestiary: ["creature", "creatures"], merchants: ["merchant", "merchants"], weapons: ["weapon", "weapons"], armour: ["armour entry", "armour entries"], shields: ["shield", "shields"], equipment: ["equipment entry", "equipment entries"], consumables: ["consumable", "consumables"], "magical-items": ["magical item", "magical items"], runes: ["rune", "runes"], spells: ["spell", "spells"], feats: ["feat", "feats"], abilities: ["ability", "abilities"], backgrounds: ["background", "backgrounds"], races: ["race", "races"], heritages: ["heritage", "heritages"], classes: ["class", "classes"], archetypes: ["archetype", "archetypes"], formulas: ["formula", "formulas"], journals: ["journal", "journals"], tables: ["roll table", "roll tables"] };

/**
 * Compare the library's file list with what this world holds. Pure.
 * @param {{path:string,sha:string}[]} files
 * @param {Map<string,{pack:string,blobSha:string,incomplete?:boolean}>} local   by shared ID
 * @param {object} o   { downloadNew, applyUpdates, localDeletion, packs?:string[], ids?:string[] }
 */
export function planSync(files, local, { downloadNew = true, applyUpdates = true, localDeletion = false, packs = null, ids = null, force = false } = {}) {
  const plan = { add: [], update: [], heldNew: [], heldUpdates: [], remove: [], archived: [], unchanged: 0, assets: new Map() };
  const wanted = (e) => (!packs || packs.includes(e.pack)) && (!ids || ids.includes(e.id));
  const seen = new Set();
  for (const f of files) {
    const a = parseAssetPath(f.path); if (a) { plan.assets.set(a.sha256, { ...a, sha: f.sha, size: f.size }); continue; }
    const e = parseEntryPath(f.path); if (!e) continue;
    seen.add(e.id);
    if (!wanted(e)) continue;
    const job = { ...e, path: f.path, sha: f.sha };
    const have = local.get(e.id);
    if (!have) (downloadNew ? plan.add : plan.heldNew).push(job);
    else if (force || have.blobSha !== f.sha || have.incomplete || have.pack !== e.pack) (applyUpdates ? plan.update : plan.heldUpdates).push({ ...job, movedFrom: have.pack !== e.pack ? have.pack : null });
    else plan.unchanged += 1;
  }
  if (!ids) for (const [id, have] of local) {
    if (seen.has(id) || (packs && !packs.includes(have.pack))) continue;
    (localDeletion ? plan.remove : plan.archived).push({ id, pack: have.pack, name: have.name ?? id });
  }
  plan.changes = plan.add.length + plan.update.length + plan.remove.length;
  plan.pending = plan.heldNew.length + plan.heldUpdates.length;
  return plan;
}

function countByPack(list) { const m = new Map(); for (const e of list) m.set(e.pack, (m.get(e.pack) ?? 0) + 1); return m; }
function joinParts(parts) { return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`; }

/** "3 new creatures, 5 new magical items, 2 updated spells and 1 unresolved dependency." */
export function describeChanges({ added = [], updated = [], removed = [], unresolved = 0 }) {
  const parts = [];
  for (const [verb, list] of [["new", added], ["updated", updated], ["removed", removed]]) {
    for (const [pack, n] of countByPack(list)) parts.push(`${n} ${verb} ${(NOUNS[pack] ?? ["entry", "entries"])[n === 1 ? 0 : 1]}`);
  }
  if (unresolved) parts.push(`${unresolved} unresolved ${unresolved === 1 ? "dependency" : "dependencies"}`);
  return parts.length ? `${joinParts(parts)}.` : "";
}

/**
 * A lock shared by every Gamesmaster client in a world, so two never run the same job at once.
 * Storage is injected (a world setting in Foundry). A holder that stops beating loses the lock.
 */
export class JobLock {
  constructor({ read, write, owner, now = () => Date.now(), ttl = 120_000, settle = async () => {} }) { Object.assign(this, { read, write, owner, now, ttl, settle }); this.held = false; }
  async acquire(job = "sync") {
    const current = this.read();
    if (current?.owner && current.owner !== this.owner && this.now() - Number(current.at) < this.ttl) return { ok: false, heldBy: current.by ?? current.owner, job: current.job };
    await this.write({ owner: this.owner, by: this.by ?? this.owner, job, at: this.now() });
    await this.settle();
    const after = this.read();
    this.held = after?.owner === this.owner;
    return this.held ? { ok: true } : { ok: false, heldBy: after?.by ?? after?.owner, job: after?.job };
  }
  async beat() { if (this.held && this.read()?.owner === this.owner) await this.write({ ...this.read(), at: this.now() }); }
  async release() { if (this.read()?.owner === this.owner) await this.write(null); this.held = false; }
}

/** How many entry files may be on request from GitHub at once during a synchronisation. */
export const READ_AHEAD = 4;
export class SyncEngine {
  /**
   * @param {object} o
   * @param {import("./github.mjs").GitHubClient} o.github
   * @param {object} o.packs    { localIndex():Promise<Map>, write(packKey, docs[]):Promise, remove(packKey, ids[]):Promise }
   * @param {object} o.assets   { has(sha):boolean, list():Promise<Set>, store(sha, ext, bytes):Promise }
   * @param {() => object} o.settings   downloadNew, applyUpdates, localDeletion, downloadArtwork, dependencyChecks
   * @param {() => object} o.environment  { system, modules:Map, hasCompendium(dep) }
   * @param {JobLock} o.lock
   */
  constructor({ github, packs, assets, settings, environment, lock, now = () => Date.now(), pause = async () => {} }) {
    Object.assign(this, { github, packs, assets, settings, environment, lock, now, pause });
    this.running = false;
  }

  /** Look, download nothing: what has changed since this world last synchronised. */
  async check(filter = {}) {
    let tree;
    try { tree = await this.github.tree(); }
    catch (error) { if (error.code === "github.conflict" || error.code === "github.notFound") return { plan: planSync([], new Map()), empty: true, files: [] }; throw error; }
    if (tree.truncated) throw new LibraryError("github.truncated", "The library is too large for GitHub to list in one request.");
    const local = await this.packs.localIndex();
    const s = this.settings();
    const plan = planSync(tree.files, local, { downloadNew: s.downloadNew, applyUpdates: s.applyUpdates, localDeletion: s.localDeletion, ...filter });
    return { plan, files: tree.files, local, treeSha: tree.sha, hasManifest: tree.files.some((f) => f.path === MANIFEST_PATH), notModified: tree.notModified };
  }

  /**
   * Download and apply. `filter` narrows to packs or shared IDs; `include.held` also takes what the
   * settings would hold back (the Gamesmaster asked for it by hand).
   */
  async run({ filter = {}, includeHeld = false, signal = null, onProgress = () => {} } = {}) {
    if (this.running) return { ok: false, busy: true, reason: "A synchronisation is already running in this window." };
    const got = await this.lock.acquire("sync");
    if (!got.ok) return { ok: false, busy: true, reason: `Another Gamesmaster (${got.heldBy}) is synchronising this world. Nothing was started here.` };
    this.running = true;
    await this.packs.open?.();
    const started = this.now(); const requestsBefore = this.github.requests;
    const result = { ok: true, added: [], updated: [], removed: [], archived: [], held: [], failed: [], unresolved: 0, unresolvedList: [], artwork: { downloaded: 0, missing: 0, reused: 0 }, cancelled: false };
    try {
      const { plan, files, local, hasManifest, empty } = await this.check(filter);
      if (empty) { result.empty = true; return result; }
      if (hasManifest) { const check = checkManifest(await this.github.json(MANIFEST_PATH)); if (!check.ok) throw new LibraryError("data.manifest", check.reason); }
      const s = this.settings();
      const adds = includeHeld ? [...plan.add, ...plan.heldNew] : plan.add;
      const updates = includeHeld ? [...plan.update, ...plan.heldUpdates] : plan.update;
      result.held = includeHeld ? [] : [...plan.heldNew.map((e) => ({ ...e, kind: "new" })), ...plan.heldUpdates.map((e) => ({ ...e, kind: "update" }))];
      result.archived = plan.archived;
      const jobs = [...adds.map((j) => ({ ...j, kind: "add" })), ...updates.map((j) => ({ ...j, kind: "update" }))];
      const total = jobs.length + plan.remove.length;
      const localAssets = await this.assets.list();
      const libraryShared = new Set(files.map((f) => parseEntryPath(f.path)?.id).filter(Boolean));
      const localShared = new Set(local.keys());
      let done = 0;
      const tick = (label) => onProgress({ done, total, label });
      tick("");
      // Read-ahead: the next few entry files are requested while the current one is being stored. Entries are still
      // validated and written one at a time and in order; only the waiting on GitHub overlaps.
      const ahead = new Map();
      const request = (i) => { for (let k = i; k < Math.min(jobs.length, i + READ_AHEAD); k += 1) if (!ahead.has(k)) ahead.set(k, this.github.blob(jobs[k].sha).then((blob) => ({ blob }), (error) => ({ error }))); };
      for (const [i, job] of jobs.entries()) {
        if (signal?.aborted) { result.cancelled = true; break; }
        try {
          request(i);
          const got = await ahead.get(i); ahead.delete(i);
          if (got.error) throw got.error;
          const entry = await this.#fetchEntry(job, got.blob);
          const missingArt = [];
          for (const asset of entry.assets) {
            if (localAssets.has(asset.sha256)) { result.artwork.reused += 1; continue; }
            if (!s.downloadArtwork) { missingArt.push(asset.sha256); continue; }
            try { await this.fetchAsset(asset, plan.assets); localAssets.add(asset.sha256); result.artwork.downloaded += 1; }
            catch (error) { log.warn(`artwork for "${entry.name}" was not stored: ${error.message}`); missingArt.push(asset.sha256); result.artwork.missing += 1; if (error.code === "github.offline" || error.code === "github.rateLimited") throw error; }
          }
          const document = clone(entry.document);
          localiseImages(document, entry.documentType, localAssets);
          let unresolved = 0;
          if (s.dependencyChecks) {
            const env = this.environment();
            const c = classifyDependencies(entry, { system: env.system, modules: env.modules, hasCompendium: env.hasCompendium, localShared, libraryShared, localAssets, libraryAssets: new Set(plan.assets.keys()) });
            unresolved = c.missing + c.unresolved + c.incompatible;
            if (unresolved) result.unresolvedList.push({ id: entry.id, name: entry.name, rows: c.rows.filter((r) => ["missing", "unresolved", "incompatible"].includes(r.status)).map((r) => ({ label: r.label, status: r.status, note: r.note })) });
            result.unresolved += unresolved;
          }
          document._id = entry.id;
          document.flags = { ...(document.flags ?? {}), [MODULE_ID]: { entry: { validation: entry.validation ? { status: entry.validation.status ?? null, acknowledged: entry.validation.acknowledged ?? [] } : null, id: entry.id, pack: entry.pack, path: job.path, blobSha: job.sha, revision: entry.revision, version: entry.version, checksum: entry.checksum, author: entry.author.login, authorName: entry.author.name ?? entry.author.login, updated: entry.updated, parent: entry.parent?.id ?? null, incomplete: missingArt.length > 0 && s.downloadArtwork, unresolved, meta: entry.meta, revisions: entry.revisions, requires: entry.requires, dependencies: entry.dependencies, system: entry.system } } };
          if (job.movedFrom) await this.packs.remove(job.movedFrom, [entry.id]);
          await this.packs.write(entry.pack, [document], entry.documentType);
          localShared.add(entry.id);
          (job.kind === "add" ? result.added : result.updated).push({ id: entry.id, name: entry.name, pack: entry.pack, documentType: entry.documentType, version: entry.version, author: entry.author.name ?? entry.author.login });
        } catch (error) {
          result.failed.push({ path: job.path, id: job.id, pack: job.pack, code: error.code ?? "error", reason: error.message });
          log.warn(`not applied: ${job.path}: ${error.message}`);
          if (error.code === "github.offline" || error.code === "github.rateLimited" || error.code === "auth.revoked" || error.code === "auth.signedOut") { result.ok = false; result.stopped = error.message; result.stoppedCode = error.code; break; }
        }
        done += 1; tick(job.path);
        await this.lock.beat(); await this.pause();
      }
      if (!result.cancelled && result.ok) {
        const byPack = new Map(); for (const r of plan.remove) byPack.set(r.pack, [...(byPack.get(r.pack) ?? []), r]);
        for (const [pack, list] of byPack) { await this.packs.remove(pack, list.map((r) => r.id)); result.removed.push(...list); done += list.length; tick(pack); }
      }
      return result;
    } catch (error) {
      result.ok = false; result.stopped = error.message; result.stoppedCode = error.code ?? "error"; result.recovery = error.recovery ?? "";
      return result;
    } finally {
      result.ms = this.now() - started; result.requests = this.github.requests - requestsBefore; result.at = new Date(this.now()).toISOString();
      result.summary = describeChanges(result);
      this.running = false;
      await Promise.resolve(this.packs.close?.()).catch((error) => log.warn("could not re-lock a shared compendium", error));
      await this.lock.release().catch(() => {});
    }
  }

  async #fetchEntry(job, blob) {
    const text = new TextDecoder().decode(base64ToBytes(blob.content));
    let entry;
    try { entry = JSON.parse(text); } catch (cause) { throw new LibraryError("data.badJson", `The shared file ${job.path} is not valid JSON, so it was not used.`, { cause }); }
    await validateEntry(entry, { path: job.path });
    if (!packByKey(entry.pack)) throw new LibraryError("data.pack", "Unknown category.");
    return entry;
  }

  /** Download one picture into the local store, after checking its checksum and that it is a picture. `listed`: sha256 → { sha, ext }. */
  async fetchAsset(asset, listed) {
    const file = listed.get(asset.sha256);
    if (!file) throw new LibraryError("asset.missing", "The picture is not in the library.");
    const blob = await this.github.blob(file.sha);
    const bytes = base64ToBytes(blob.content);
    if ((await sha256Hex(bytes)) !== asset.sha256) throw new LibraryError("asset.checksum", "The picture does not match its checksum, so it was not stored.");
    if (!looksLikeImage(bytes, file.ext)) throw new LibraryError("asset.notImage", "The file is not a picture, so it was not stored.");
    await this.assets.store(asset.sha256, file.ext, bytes);
  }
}
