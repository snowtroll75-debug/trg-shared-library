/**
 * Publishing. Builds a shared entry from a document and writes it, its artwork and the content
 * index to the library as ONE commit. If another Gamesmaster published in the meantime the commit
 * is refused; everything is then re-read and re-checked against the new state and tried again, so
 * no publication is ever lost or written blind.
 */
import { SYSTEM_ID } from "./constants.mjs";
import { bytesToBase64, canonical, checksumOf, clone, isSharedId, newSharedId, sha256Hex } from "./ids.mjs";
import { facetsOf } from "./facets.mjs";
import { ENTRY_FORMAT, MANIFEST_PATH, SCHEMA_VERSION, checkManifest, entryPath, entryText, newManifest, packByKey, packsFor, parseAssetPath, parseEntryPath, validateEntry } from "./schema.mjs";
import { sanitise, summarise } from "./serialise.mjs";
import { prepareAssets } from "./assets.mjs";
import { collectDependencies } from "./dependencies.mjs";
import { LibraryError, log } from "./log.mjs";
import { PATHS, REFUSAL, can, parsePath, roleOf } from "./roles.mjs";
import { summariseChanges } from "./diff.mjs";

export const INDEX_PATH = "index.json";
export const MAX_ATTEMPTS = 4;
export const DEFAULT_OPTIONS = Object.freeze({ portrait: true, token: true, icons: true, otherArt: true, embeddedItems: true, effects: true, spells: true, abilities: true, associated: false, gmNotes: false, dependencies: true, state: "restored" });

export function bumpVersion(version, bump = "patch") {
  const [a, b, c] = String(version).split(".").map((n) => parseInt(n, 10) || 0);
  return bump === "major" ? `${a + 1}.0.0` : bump === "minor" ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
}
const tidyList = (value) => [...new Set((Array.isArray(value) ? value : String(value ?? "").split(/[,;\n]/)).map((t) => String(t).trim()).filter(Boolean))].slice(0, 40);

/**
 * Build one entry. Pure apart from the injected file reader and hash.
 * @param {object} o
 * @param {object} o.source            the document's stored data (toObject())
 * @param {string} o.documentType
 * @param {string} o.pack              shared pack key the author chose
 * @param {string} o.id                the shared ID (new, or the existing entry's)
 * @param {"new"|"update"|"variant"} o.mode
 * @param {object|null} o.previous     the library's current entry, for an update
 * @param {object|null} o.parent       { id, revision, version } for a variant
 * @param {object} o.meta              description, tags, source, notes, bump, level, effectiveLevel, designPoints, status, visibility
 * @param {object} o.options           see DEFAULT_OPTIONS
 * @param {object} [o.live]            calculated maximums and player ownership from the live document
 * @param {{login:string,id:number,name:string}} o.author
 * @param {object} o.context           { system:{id,version}, modules:[{id,title,version,active}], sharedFor, repository }
 * @param {object} o.io                { read(path), hash(bytes) }
 * @param {Map<string,string>} o.existingAssets
 */
export async function buildPublication({ source, documentType, pack, id, mode = "new", previous = null, parent = null, meta = {}, options = {}, live = {}, author, context, io, existingAssets = new Map(), now = () => new Date().toISOString() }) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  if (!isSharedId(id)) throw new LibraryError("publish.id", "The shared ID is malformed.");
  const spec = packByKey(pack);
  if (!spec || !packsFor(documentType, source.type, source).some((p) => p.key === pack)) throw new LibraryError("publish.pack", `A ${source.type ?? documentType} cannot be filed under that compendium.`);
  const activeScopes = (context.modules ?? []).filter((m) => m.active && m.trg).map((m) => m.id);
  let working = clone(source);
  if (documentType === "Actor") {
    if (!opts.spells) working.items = (working.items ?? []).filter((i) => i.type !== "spell");
    if (!opts.abilities) working.items = (working.items ?? []).filter((i) => i.type !== "ability");
  }
  const { document, report } = sanitise(working, { documentType, state: opts.state, gmNotes: opts.gmNotes, effects: opts.effects, embeddedItems: opts.embeddedItems, keepFlagScopes: activeScopes, sharedFor: context.sharedFor, self: { pack, id }, live });
  const art = await prepareAssets(document, documentType, { include: { portrait: opts.portrait, token: opts.token, icons: opts.icons, other: opts.otherArt }, read: io.read, hash: io.hash, existing: existingAssets });
  for (const m of report.scene?.modules ?? []) art.modules.add(m);
  const deps = collectDependencies(document, { report, assets: art.assets, artModules: art.modules, system: context.system, modules: context.modules ?? [] });
  const facts = summarise(document, documentType);
  const checksum = await checksumOf(document);
  const date = now();
  const version = mode === "update" && previous ? bumpVersion(previous.version, meta.bump) : "1.0.0";
  const revision = mode === "update" && previous ? previous.revision + 1 : 1;
  const history = mode === "update" && previous ? clone(previous.revisions) : [];
  history.push({ revision, version, date, by: author.login, notes: String(meta.notes ?? "").trim().slice(0, 2000) || (revision === 1 ? "First publication." : ""), checksum, changes: previous && mode === "update" ? summariseChanges(previous.document, document) : null });
  const entry = {
    format: ENTRY_FORMAT, schemaVersion: SCHEMA_VERSION, id, documentType, type: source.type ?? documentType, pack, name: document.name,
    meta: {
      description: String(meta.description ?? "").trim().slice(0, 4000), category: spec.label.replace(/^Shared /, ""),
      level: ["Scene", "Macro"].includes(documentType) ? null : meta.level ?? facts.storedLevel ?? null, effectiveLevel: meta.effectiveLevel ?? facts.effectiveLevel ?? null, designPoints: meta.designPoints ?? facts.designPoints ?? null,
      traits: facts.traits, source: String(meta.source ?? facts.source ?? "").trim().slice(0, 200), tags: tidyList(meta.tags),
      visibility: "library", status: mode === "update" && previous?.meta?.status === "deprecated" ? "deprecated" : "published", replacement: mode === "update" ? previous?.meta?.replacement ?? null : null
    },
    author: mode === "update" && previous ? previous.author : { login: author.login, id: author.id ?? null, name: author.name ?? author.login },
    owner: mode === "update" && previous ? previous.owner ?? previous.author.login : author.login,
    created: mode === "update" && previous ? previous.created ?? previous.origin?.created ?? date : date,
    origin: mode === "update" && previous ? previous.origin : { documentId: report.originalId, repository: context.repository ?? null, created: date },
    parent: mode === "variant" && parent ? { id: parent.id, revision: parent.revision ?? null, version: parent.version ?? null } : previous?.parent ?? null,
    version, revision, revisions: history, updated: date, updatedBy: author.login,
    system: { id: SYSTEM_ID, version: context.system.version },
    requires: opts.dependencies ? deps.requires : deps.requires.filter((r) => r.kind === "system"),
    dependencies: opts.dependencies ? deps.dependencies : deps.dependencies.filter((d) => d.kind === "asset"),
    assets: art.assets.map(({ sha256, ext, path, role, bytes, original }) => ({ sha256, ext, path, role, bytes: bytes ?? null, original: original ?? null })),
    options: { state: opts.state, gmNotes: opts.gmNotes, embeddedItems: opts.embeddedItems, effects: opts.effects },
    contents: { items: facts.items, spells: facts.spells, feats: facts.feats, abilities: facts.abilities, equipment: facts.equipment, effects: facts.effects, pages: facts.pages, results: facts.results, levels: facts.levels, walls: facts.walls, lights: facts.lights, tiles: facts.tiles, drawings: facts.drawings, notes: facts.notes, sounds: facts.sounds, regions: facts.regions, lines: facts.lines },
    checksum, document
  };
  const path = entryPath(pack, id);
  await validateEntry(entry, { path });
  const text = entryText(entry);
  return { entry, path, text, uploads: art.uploads, report, issues: art.issues, facts, dependencies: deps };
}

export function indexRow(entry, path) {
  return {
    path, name: entry.name, documentType: entry.documentType, type: entry.type, pack: entry.pack, version: entry.version, revision: entry.revision,
    author: entry.author.login, authorName: entry.author.name ?? entry.author.login, owner: entry.owner ?? entry.author.login, created: entry.created ?? entry.origin?.created ?? null,
    updated: entry.updated, updatedBy: entry.updatedBy ?? null, level: entry.meta.level ?? null, effectiveLevel: entry.meta.effectiveLevel ?? null, traits: entry.meta.traits ?? [], tags: entry.meta.tags ?? [],
    description: String(entry.meta.description ?? "").slice(0, 300), source: entry.meta.source ?? "", status: entry.meta.status ?? "published", replacement: entry.meta.replacement ?? null,
    parent: entry.parent?.id ?? null, checksum: entry.checksum, validation: entry.validation?.status ?? null, facets: facetsOf(entry.documentType, entry.type, entry.document),
    requires: entry.requires.filter((r) => r.kind === "module" && !r.optional).map((r) => r.id), shared: entry.dependencies.filter((d) => d.kind === "shared" && !d.optional).map((d) => d.id)
  };
}

/** Entries that would be affected if this one went: those that link to it, and its variants. Read from the index. */
export function dependentsOf(index, id) {
  return Object.entries(index?.entries ?? {}).filter(([other, r]) => other !== id && r.status !== "archived" && ((r.shared ?? []).includes(id) || r.parent === id || r.replacement === id))
    .map(([other, r]) => ({ id: other, name: r.name, why: r.parent === id ? "variant" : r.replacement === id ? "replacement" : "link" }));
}

/**
 * A new revision of `previous` whose content is taken from `source` (an older revision, an approved
 * proposal, the archived copy, or `previous` itself with a changed status). Pure.
 */
export function reviseFrom(previous, source, { by, notes, bump = "patch", now, meta = {}, owner = null, approvedBy = null, changesFrom = previous }) {
  const revision = previous.revision + 1; const version = bumpVersion(previous.version, bump);
  const entry = {
    ...clone(previous), name: source.name, type: source.type, document: clone(source.document), checksum: source.checksum,
    assets: clone(source.assets), dependencies: clone(source.dependencies), requires: clone(source.requires), options: clone(source.options ?? previous.options), contents: clone(source.contents ?? previous.contents), system: clone(source.system ?? previous.system),
    meta: { ...clone(previous.meta), ...clone(source.meta ?? {}), status: previous.meta?.status ?? "published", replacement: previous.meta?.replacement ?? null, ...meta },
    owner: owner ?? previous.owner ?? previous.author.login, version, revision, updated: now, updatedBy: by,
    validation: clone(source.validation ?? null)
  };
  delete entry.archived;
  entry.revisions = [...clone(previous.revisions), { revision, version, date: now, by, notes: String(notes ?? "").slice(0, 2000), checksum: entry.checksum, changes: summariseChanges(changesFrom.document, entry.document), ...(approvedBy ? { approvedBy } : {}) }];
  return entry;
}

/** The stages an entry moves through on the way to a sourcebook. "shared" is where every published entry starts. */
export const REVIEW_STAGES = Object.freeze(["shared", "underReview", "playtesting", "approved", "candidate", "official"]);
export const FEEDBACK_FIELDS = Object.freeze(["notes", "encounter", "balance", "issues", "suggestions", "automation"]);
export const RECOMMENDATIONS = Object.freeze(["none", "approve", "changes", "reject"]);
export function cleanFeedback(f = {}) {
  const out = {}; for (const key of FEEDBACK_FIELDS) out[key] = String(f[key] ?? "").trim().slice(0, 4000);
  const el = Number(f.recommendedEL); out.recommendedEL = f.recommendedEL !== "" && f.recommendedEL !== null && f.recommendedEL !== undefined && Number.isFinite(el) && el >= 0 && el <= 40 ? el : null;
  out.recommendation = RECOMMENDATIONS.includes(f.recommendation) ? f.recommendation : "none";
  return out;
}
export const hasFeedback = (f) => FEEDBACK_FIELDS.some((k) => f[k]) || f.recommendedEL !== null || f.recommendation !== "none";

/** Which findings were marked as intended. A new mark, or one withdrawn, is a change worth publishing even when the document is the same. */
const ackIds = (entry) => (entry?.validation?.acknowledged ?? []).map((a) => a.id).sort();

/** Entries with the same name and type under a different shared ID: a warning, never an identity. */
export function findSameName(rows, { name, type, id }) {
  const wanted = String(name).trim().toLowerCase();
  return Object.entries(rows ?? {}).filter(([otherId, r]) => otherId !== id && r.type === type && String(r.name).trim().toLowerCase() === wanted).map(([otherId, r]) => ({ id: otherId, ...r }));
}

export class Publisher {
  /**
   * @param {Function} [o.validate]  async (entry, request) => record | null. Runs on what is about to be published; the record it
   *   returns is stored with the entry. It may throw a LibraryError to stop the publication (unusable content).
   */
  constructor({ github, author, context, io, validate = null, now = () => new Date().toISOString() }) { Object.assign(this, { github, author, context, io, validate, now }); }
  async #validated(built, request) {
    if (!this.validate) return built;
    built.entry.validation = (await this.validate(built.entry, request)) ?? null;
    built.text = entryText(built.entry);
    return built;
  }

  /** The library as it stands: head, files, manifest, index, who has which role, what is archived or proposed. */
  async remote() {
    const head = await this.github.head();
    const tree = await this.github.tree(head);
    if (tree.truncated) throw new LibraryError("github.truncated", "The library is too large for GitHub to list in one request.");
    const byPath = new Map(tree.files.map((f) => [f.path, f]));
    const manifest = byPath.has(MANIFEST_PATH) ? await this.github.json(MANIFEST_PATH, head) : null;
    const check = checkManifest(manifest);
    if (!check.ok) throw new LibraryError("data.manifest", check.reason);
    let index = byPath.has(INDEX_PATH) ? await this.github.json(INDEX_PATH, head).catch(() => null) : null;
    if (!index || typeof index.entries !== "object") index = { schemaVersion: SCHEMA_VERSION, entries: {}, assets: {} };
    const assets = new Map(); const entries = new Map(); const archived = new Map(); const proposals = []; const contributors = new Map(); const snapshots = new Map(); const feedback = []; const reviews = [];
    for (const f of tree.files) {
      const a = parseAssetPath(f.path); if (a) { assets.set(a.sha256, f.path); continue; }
      const e = parseEntryPath(f.path); if (e) { entries.set(e.id, { ...e, path: f.path, sha: f.sha }); continue; }
      const p = parsePath(f.path);
      if (p.kind === "archived") archived.set(p.id, { id: p.id, path: f.path, sha: f.sha });
      else if (p.kind === "proposal") proposals.push({ entry: p.entry, id: p.id, path: f.path, sha: f.sha });
      else if (p.kind === "feedback") feedback.push({ entry: p.entry, id: p.id, path: f.path, sha: f.sha });
      else if (p.kind === "review") reviews.push({ entry: p.entry, path: f.path, sha: f.sha });
      else if (p.kind === "snapshot") snapshots.set(`${p.id}:${p.revision}`, f.path);
      else if (p.kind === "contributor") contributors.set(p.login, await this.github.json(f.path, head).catch(() => null));
    }
    for (const [k, v] of contributors) if (!v) contributors.delete(k);
    // Before the first publication there is nothing to administer: whoever initialises the library is its administrator.
    const role = manifest ? roleOf(this.author.login, contributors, manifest) : "administrator";
    return { head, byPath, manifest, index, assets, entries, archived, proposals, contributors, snapshots, feedback, reviews, role, me: String(this.author.login ?? "").toLowerCase() };
  }

  #require(remote, action, entry = null) {
    const owner = entry ? String(entry.owner ?? entry.author?.login ?? "").toLowerCase() === remote.me : false;
    if (!can(remote.role, action, { owner })) {
      const error = new LibraryError(`role.${action}`, REFUSAL[action] ?? "Your role in this library does not allow that.", { recovery: `Your role is ${remote.role}.` });
      error.role = remote.role; throw error;
    }
  }
  async #entry(remote, id) {
    const where = remote.entries.get(id); if (!where) return null;
    const text = await this.github.text(where.path, remote.head);
    const entry = JSON.parse(text); await validateEntry(entry, { path: where.path });
    return { where, text, entry };
  }
  #index(remote) { const index = clone(remote.index); index.schemaVersion = SCHEMA_VERSION; index.entries ??= {}; index.assets ??= {}; return index; }

  /**
   * Read, build, commit as one change; if another Gamesmaster got there first, read again and rebuild.
   * `build(remote)` returns { files: Map, message, result, index? } or { files: null, result } for nothing to do.
   */
  async transact(build, { onProgress = () => {}, signal = null } = {}) {
    let lastError = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (signal?.aborted) throw new LibraryError("publish.cancelled", "Cancelled. Nothing was uploaded.");
      onProgress({ stage: "reading", attempt });
      const remote = await this.remote();
      const out = await build(remote);
      if (!out.files || !out.files.size) return { commit: null, attempts: attempt, ...out.result };
      if (!remote.manifest) out.files.set(MANIFEST_PATH, { path: MANIFEST_PATH, text: `${JSON.stringify(newManifest({ by: this.author.login, date: this.now() }), null, 1)}\n` });
      if (out.index) { out.index.updated = this.now(); out.files.set(INDEX_PATH, { path: INDEX_PATH, text: `${JSON.stringify(out.index, null, 1)}\n` }); }
      onProgress({ stage: "uploading", attempt, files: out.files.size });
      try {
        const commit = await this.github.commitFiles({ parent: remote.head, files: [...out.files.values()], message: out.message });
        log.info(`${out.message} — commit ${commit.slice(0, 7)} (attempt ${attempt})`);
        return { commit, attempts: attempt, ...out.result };
      } catch (error) {
        if (error.code !== "github.conflict") throw error;
        lastError = error; log.info("the library moved meanwhile; re-reading and trying again");
      }
    }
    throw new LibraryError("publish.busy", "The library kept changing while this was being saved. Nothing was uploaded.", { cause: lastError, recovery: "Try again in a moment." });
  }

  /**
   * Publish one or more documents as a single commit.
   * @param {object[]} requests  { source, documentType, pack, mode, id?, baseRevision?, parent?, meta, options, live }
   *   mode "new" | "variant" | "update"; `force: true` on an update means the author has seen the conflict and keeps their version.
   */
  async publish(requests, options = {}) {
    for (const r of requests) if (r.mode !== "update" && !r.id) r.id = newSharedId();
    return this.transact(async (remote) => {
      const files = new Map(); const published = []; const unchanged = []; const index = this.#index(remote);
      // Documents published together may link to one another: their IDs are known before any is built.
      const batch = new Map(requests.filter((r) => r.source?._id).map((r) => [`${r.documentType}.${r.source._id}`, { pack: r.pack, id: r.id }]));
      const sharedFor = (type, docId) => batch.get(`${type}.${docId}`) ?? this.context.sharedFor?.(type, docId) ?? null;
      const assetsNow = new Map(remote.assets);
      for (const request of requests) {
        let previous = null; let was = null;
        if (request.mode === "update") {
          was = await this.#entry(remote, request.id);
          if (!was) throw new LibraryError("publish.gone", `"${request.source.name}" is no longer in the library, so it cannot be updated. Publish it as a new entry or a variant instead.`);
          previous = was.entry;
          if (!can(remote.role, "updateEntry", { owner: (previous.owner ?? previous.author.login).toLowerCase() === remote.me })) throw new LibraryError("publish.notOwner", `"${previous.name}" belongs to ${previous.author.name ?? previous.author.login}. Publish your version as a variant, or propose an update.`, { recovery: `Your role is ${remote.role}.` });
          if (!request.force && request.baseRevision != null && previous.revision !== request.baseRevision) {
            const error = new LibraryError("publish.conflict", `"${previous.name}" has changed in the library since your copy was taken (revision ${previous.revision}; yours was based on ${request.baseRevision}). Nothing was uploaded.`, { recovery: "Resolve the conflict, publish a variant or propose an update." });
            error.remoteRevision = previous.revision; error.entryId = request.id; throw error;
          }
        } else {
          this.#require(remote, request.mode === "variant" ? "variant" : "publish");
          if (remote.entries.has(request.id) || remote.archived.has(request.id)) throw new LibraryError("publish.idTaken", "That shared ID is already in use. Nothing was uploaded.");
        }
        const built = await buildPublication({ ...request, previous, author: this.author, context: { ...this.context, sharedFor }, io: this.io, existingAssets: assetsNow, now: this.now });
        await this.#validated(built, request);
        if (previous && previous.checksum === built.entry.checksum && previous.pack === built.entry.pack && canonical(previous.meta) === canonical(built.entry.meta) && canonical(ackIds(previous)) === canonical(ackIds(built.entry))) { unchanged.push({ id: request.id, name: previous.name }); continue; }
        files.set(built.path, { path: built.path, text: built.text });
        if (was) { files.set(PATHS.snapshot(request.id, previous.revision), { path: PATHS.snapshot(request.id, previous.revision), text: was.text }); if (was.where.path !== built.path) files.set(was.where.path, { path: was.where.path, remove: true }); }
        for (const up of built.uploads) { files.set(up.path, { path: up.path, base64: bytesToBase64(up.bytes) }); assetsNow.set(parseAssetPath(up.path).sha256, up.path); }
        for (const a of built.entry.assets) index.assets[a.sha256] = a.path;
        index.entries[request.id] = indexRow(built.entry, built.path);
        published.push({ id: request.id, name: built.entry.name, pack: built.entry.pack, path: built.path, revision: built.entry.revision, version: built.entry.version, checksum: built.entry.checksum, documentType: built.entry.documentType, issues: built.issues, sourceId: built.report.originalId, uploads: built.uploads.length });
      }
      const names = published.map((p) => p.name);
      return { files, index, result: { published, unchanged }, message: `${requests[0].mode === "update" ? "Update" : "Publish"} ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} (${this.author.login})` };
    }, options);
  }

  /** A stored revision of an entry (the current one, or one kept in the archive). */
  async revision(id, revision, remote = null) {
    const r = remote ?? await this.remote();
    const where = r.entries.get(id) ?? r.archived.get(id);
    if (!where) throw new LibraryError("publish.gone", "That entry is not in the library.");
    const current = await this.github.json(where.path, r.head);
    if (revision == null || current.revision === revision) return current;
    const path = r.snapshots.get(`${id}:${revision}`);
    if (!path) throw new LibraryError("history.missing", `Revision ${revision} was not kept. Revisions published before version 0.3.0 of the module have no stored copy.`);
    const old = await this.github.json(path, r.head);
    await validateEntry(old);
    return old;
  }

  /** One commit that puts a new revision of an entry in place, keeping the old one. Shared by restore, deprecate, approve and transfer. */
  async #revise(id, action, make, message) {
    return this.transact(async (remote) => {
      const was = await this.#entry(remote, id);
      if (!was) throw new LibraryError("publish.gone", "That entry is no longer in the library.");
      this.#require(remote, action, was.entry);
      const made = await make(was.entry, remote);
      const entry = made.entry; const path = entryPath(entry.pack, id);
      await validateEntry(entry, { path });
      const files = new Map([[path, { path, text: entryText(entry) }], [PATHS.snapshot(id, was.entry.revision), { path: PATHS.snapshot(id, was.entry.revision), text: was.text }]]);
      for (const extra of made.files ?? []) files.set(extra.path, extra);
      const index = this.#index(remote); index.entries[id] = indexRow(entry, path);
      return { files, index, message: `${message(entry)} (${this.author.login})`, result: { entry: { id, name: entry.name, pack: entry.pack, revision: entry.revision, version: entry.version, checksum: entry.checksum, documentType: entry.documentType } } };
    });
  }

  /** Bring an earlier revision back as a NEW revision: nothing is rewound, and the history shows what happened. */
  restoreRevision(id, revision, { notes = "" } = {}) {
    return this.#revise(id, "restoreRevision", async (previous, remote) => {
      const old = await this.revision(id, revision, remote);
      if (old.checksum === previous.checksum) throw new LibraryError("history.same", `Revision ${revision} is the same as the current one. Nothing was changed.`);
      return { entry: reviseFrom(previous, old, { by: this.author.login, now: this.now(), bump: "minor", notes: notes || `Restored revision ${revision} (version ${old.version}).`, meta: { ...old.meta, status: previous.meta.status, replacement: previous.meta.replacement ?? null } }) };
    }, (e) => `Restore ${e.name} to an earlier revision`);
  }

  /** Mark an entry as superseded (or clear the mark). It stays available; Gamesmasters are told what replaces it. */
  deprecate(id, { replacement = null, reason = "", undo = false } = {}) {
    return this.#revise(id, "deprecate", async (previous, remote) => {
      if (replacement && !remote.entries.has(replacement)) throw new LibraryError("publish.gone", "The replacement is not an entry in the library.");
      return { entry: reviseFrom(previous, previous, { by: this.author.login, now: this.now(), notes: undo ? "No longer deprecated." : `Deprecated.${reason ? ` ${reason}` : ""}`, meta: { status: undo ? "published" : "deprecated", replacement: undo ? null : replacement } }) };
    }, (e) => `${undo ? "Reinstate" : "Deprecate"} ${e.name}`);
  }

  transferOwnership(id, login) {
    return this.#revise(id, "transferOwnership", async (previous, remote) => {
      const to = String(login ?? "").toLowerCase();
      if (!can(roleOf(to, remote.contributors, remote.manifest), "publish")) throw new LibraryError("role.target", `${login} is not a Contributor in this library.`);
      return { entry: reviseFrom(previous, previous, { by: this.author.login, now: this.now(), owner: to, notes: `Ownership transferred from ${previous.owner ?? previous.author.login} to ${to}.` }) };
    }, (e) => `Transfer ${e.name}`);
  }

  /** Take an entry out of the shared compendia without losing it: it moves to the archive, whole. */
  archive(id, { reason = "", replacement = null } = {}) {
    return this.transact(async (remote) => {
      const was = await this.#entry(remote, id);
      if (!was) throw new LibraryError("publish.gone", "That entry is no longer in the library.");
      this.#require(remote, "archive", was.entry);
      const stored = { ...was.entry, archived: { by: this.author.login, date: this.now(), reason: String(reason).slice(0, 500), replacement } };
      const path = PATHS.archived(id);
      const index = this.#index(remote); index.entries[id] = { ...indexRow(was.entry, path), status: "archived", archived: stored.archived };
      const files = new Map([[path, { path, text: entryText(stored) }], [was.where.path, { path: was.where.path, remove: true }]]);
      return { files, index, message: `Archive ${was.entry.name} (${this.author.login})`, result: { archived: { id, name: was.entry.name, pack: was.entry.pack }, dependents: dependentsOf(remote.index, id) } };
    });
  }

  /** Bring an archived entry back, as a new revision. */
  restoreArchived(id) {
    return this.transact(async (remote) => {
      const where = remote.archived.get(id);
      if (!where) throw new LibraryError("publish.gone", "That entry is not in the archive.");
      const stored = await this.github.json(where.path, remote.head);
      this.#require(remote, "restoreArchived", stored);
      const entry = reviseFrom(stored, stored, { by: this.author.login, now: this.now(), notes: "Restored from the archive." });
      const path = entryPath(entry.pack, id); await validateEntry(entry, { path });
      const index = this.#index(remote); index.entries[id] = indexRow(entry, path);
      const files = new Map([[path, { path, text: entryText(entry) }], [where.path, { path: where.path, remove: true }]]);
      return { files, index, message: `Restore ${entry.name} from the archive (${this.author.login})`, result: { entry: { id, name: entry.name, pack: entry.pack, revision: entry.revision } } };
    });
  }

  /** Remove an entry, its stored revisions and its proposals for good. Administrators only; artwork is left (other entries may use it). */
  deleteForever(id) {
    return this.transact(async (remote) => {
      this.#require(remote, "deleteForever");
      const where = remote.entries.get(id) ?? remote.archived.get(id);
      if (!where) throw new LibraryError("publish.gone", "That entry is not in the library.");
      const files = new Map([[where.path, { path: where.path, remove: true }]]);
      for (const [key, path] of remote.snapshots) if (key.startsWith(`${id}:`)) files.set(path, { path, remove: true });
      for (const p of remote.proposals) if (p.entry === id) files.set(p.path, { path: p.path, remove: true });
      const index = this.#index(remote); const name = index.entries[id]?.name ?? id; delete index.entries[id];
      return { files, index, message: `Delete ${name} permanently (${this.author.login})`, result: { deleted: { id, name }, dependents: dependentsOf(remote.index, id) } };
    });
  }

  /** Offer a change to someone else's entry. Nothing in the entry changes until its owner or an editor approves. */
  propose(request) {
    const proposalId = newSharedId();
    return this.transact(async (remote) => {
      this.#require(remote, "propose");
      const was = await this.#entry(remote, request.id);
      if (!was) throw new LibraryError("publish.gone", "That entry is no longer in the library.");
      const built = await buildPublication({ ...request, mode: "update", previous: was.entry, author: this.author, context: this.context, io: this.io, existingAssets: remote.assets, now: this.now });
      await this.#validated(built, request);
      if (built.entry.checksum === was.entry.checksum) throw new LibraryError("proposal.same", "Your copy is the same as the shared entry: there is nothing to propose.");
      const proposal = { format: "trg-shared-proposal", schemaVersion: SCHEMA_VERSION, id: proposalId, entry: request.id, name: was.entry.name, baseRevision: was.entry.revision, by: this.author.login, byName: this.author.name ?? this.author.login, date: this.now(), notes: String(request.meta?.notes ?? "").slice(0, 2000), status: "pending", changes: summariseChanges(was.entry.document, built.entry.document), proposed: built.entry };
      const path = PATHS.proposal(request.id, proposalId);
      const files = new Map([[path, { path, text: `${JSON.stringify(proposal, null, 1)}\n` }]]);
      for (const up of built.uploads) files.set(up.path, { path: up.path, base64: bytesToBase64(up.bytes) });
      return { files, message: `Propose an update to ${was.entry.name} (${this.author.login})`, result: { proposal: { id: proposalId, entry: request.id, name: was.entry.name, baseRevision: was.entry.revision } } };
    });
  }

  async proposal(entryId, proposalId, remote = null) {
    const r = remote ?? await this.remote();
    const found = r.proposals.find((p) => p.entry === entryId && p.id === proposalId);
    if (!found) throw new LibraryError("proposal.gone", "That proposal is no longer in the library.");
    return { ...(await this.github.json(found.path, r.head)), path: found.path };
  }

  /** Approve (the proposal becomes the entry's next revision, credited to its author), reject or withdraw. */
  decideProposal(entryId, proposalId, { decision, reason = "" }) {
    return this.transact(async (remote) => {
      const proposal = await this.proposal(entryId, proposalId, remote); const path = proposal.path; delete proposal.path;
      if (proposal.status !== "pending") throw new LibraryError("proposal.decided", `That proposal has already been ${proposal.status}.`);
      const was = await this.#entry(remote, entryId);
      const files = new Map(); let index = null; let result = { proposal: { id: proposalId, entry: entryId, name: proposal.name, status: decision } };
      if (decision === "withdrawn") { if (String(proposal.by).toLowerCase() !== remote.me) throw new LibraryError("role.withdrawProposal", "Only its author may withdraw a proposal."); }
      else {
        if (!was && decision === "approved") throw new LibraryError("publish.gone", "The entry is no longer in the library, so the proposal cannot be approved.");
        if (was) this.#require(remote, "decideProposal", was.entry); else this.#require(remote, "decideProposal");
      }
      if (decision === "approved") {
        if (was.entry.revision !== proposal.baseRevision) {
          const error = new LibraryError("proposal.outdated", `This proposal was written against revision ${proposal.baseRevision}; the entry is now at revision ${was.entry.revision}. Reject it with a note, or ask its author to submit it again.`); error.remoteRevision = was.entry.revision; throw error;
        }
        const entry = reviseFrom(was.entry, proposal.proposed, { by: proposal.by, approvedBy: this.author.login, now: this.now(), bump: "minor", notes: proposal.notes || `Proposed by ${proposal.byName ?? proposal.by}.`, meta: { ...proposal.proposed.meta, status: was.entry.meta.status, replacement: was.entry.meta.replacement ?? null } });
        const entryFile = entryPath(entry.pack, entryId); await validateEntry(entry, { path: entryFile });
        files.set(entryFile, { path: entryFile, text: entryText(entry) });
        files.set(PATHS.snapshot(entryId, was.entry.revision), { path: PATHS.snapshot(entryId, was.entry.revision), text: was.text });
        if (was.where.path !== entryFile) files.set(was.where.path, { path: was.where.path, remove: true });
        index = this.#index(remote); index.entries[entryId] = indexRow(entry, entryFile); for (const a of entry.assets) index.assets[a.sha256] = a.path;
        result.entry = { id: entryId, name: entry.name, pack: entry.pack, revision: entry.revision, version: entry.version };
      }
      const decided = { ...proposal, status: decision, decidedBy: this.author.login, decidedAt: this.now(), reason: String(reason).slice(0, 1000) };
      files.set(path, { path, text: `${JSON.stringify(decided, null, 1)}\n` });
      const verb = { approved: "Approve", rejected: "Reject", withdrawn: "Withdraw" }[decision];
      if (!verb) throw new LibraryError("proposal.decision", "Unknown decision.");
      return { files, index, message: `${verb} a proposal for ${proposal.name} (${this.author.login})`, result };
    });
  }

  /**
   * Record playtest feedback against the entry's current revision. Stored in its own file, never in the entry:
   * the mechanics are not touched and the entry's revision does not change.
   */
  addFeedback(entryId, fields) {
    return this.transact(async (remote) => {
      this.#require(remote, "feedback");
      const row = remote.index.entries?.[entryId]; if (!row || !remote.entries.has(entryId)) throw new LibraryError("feedback.entry", "That entry is not in the library.");
      const record = cleanFeedback(fields); if (!hasFeedback(record)) throw new LibraryError("feedback.empty", "Write something before saving feedback.");
      const id = newSharedId(new Set(remote.feedback.map((f) => f.id)));
      const full = { format: "trg-shared-feedback", schemaVersion: SCHEMA_VERSION, id, entry: entryId, name: row.name, revision: row.revision, version: row.version, by: this.author.login, byName: this.author.name ?? this.author.login, at: this.now(), status: "open", ...record };
      const path = PATHS.feedback(entryId, id);
      return { files: new Map([[path, { path, text: `${JSON.stringify(full, null, 1)}\n` }]]), message: `Feedback on ${row.name} (${this.author.login})`, result: { feedback: full } };
    });
  }
  /** Withdraw your own feedback, or (Administrator) mark it reviewed with a note. The record is kept either way. */
  setFeedbackStatus(entryId, id, { status, note = "" }) {
    return this.transact(async (remote) => {
      const where = remote.feedback.find((f) => f.entry === entryId && f.id === id); if (!where) throw new LibraryError("feedback.gone", "That feedback is no longer in the library.");
      const old = await this.github.json(where.path, remote.head); const mine = String(old.by ?? "").toLowerCase() === remote.me;
      if (status === "reviewed" || old.status === "reviewed") this.#require(remote, "reviewFeedback");
      else if (status === "withdrawn") { if (!mine && remote.role !== "administrator") throw new LibraryError("feedback.notYours", "Only its author may withdraw feedback."); }
      else throw new LibraryError("feedback.status", "Feedback can be withdrawn or marked reviewed.");
      const full = { ...old, status, ...(status === "reviewed" ? { reviewedBy: this.author.login, reviewedAt: this.now(), reviewNote: String(note ?? "").slice(0, 2000) } : { withdrawnAt: this.now() }) };
      return { files: new Map([[where.path, { path: where.path, text: `${JSON.stringify(full, null, 1)}\n` }]]), message: `Feedback on ${old.name} ${status} (${this.author.login})`, result: { feedback: full } };
    });
  }
  /**
   * Set an entry's review stage, its destination sourcebook and the permissions note. Administrators only.
   * Kept in its own file with its history; the entry is not changed. Nothing here touches an official repository.
   */
  setReview(entryId, { stage, destination = "", permissions = null, note = "", packaged = false }) {
    return this.transact(async (remote) => {
      this.#require(remote, "manageReview");
      const row = remote.index.entries?.[entryId]; if (!row) throw new LibraryError("review.entry", "That entry is not in the library.");
      if (!REVIEW_STAGES.includes(stage)) throw new LibraryError("review.stage", "That is not a review status.");
      const where = remote.reviews.find((r) => r.entry === entryId); const old = where ? await this.github.json(where.path, remote.head).catch(() => null) : null;
      const now = this.now(); const by = this.author.login;
      const record = { format: "trg-shared-review", schemaVersion: SCHEMA_VERSION, entry: entryId, name: row.name, stage, destination: String(destination ?? "").slice(0, 80), permissions: permissions ?? old?.permissions ?? { confirmed: false, note: "" }, updated: now, updatedBy: by,
        history: [...(old?.history ?? []), { stage, destination: String(destination ?? "").slice(0, 80), revision: row.revision, by, at: now, note: String(note ?? "").slice(0, 2000) }], packages: [...(old?.packages ?? []), ...(packaged ? [{ at: now, by, revision: row.revision, version: row.version }] : [])] };
      const path = PATHS.review(entryId);
      return { files: new Map([[path, { path, text: `${JSON.stringify(record, null, 1)}\n` }]]), message: `Review: ${row.name} is ${stage}${destination ? ` for ${destination}` : ""} (${by})`, result: { review: record } };
    });
  }

  /** Add a contributor or change their role. Administrators only. Takes effect for pushes made after this commit. */
  setContributor({ login, name = "", role, active = true }) {
    const key = String(login ?? "").trim().toLowerCase();
    return this.transact(async (remote) => {
      this.#require(remote, "manageContributors");
      if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(key)) throw new LibraryError("role.login", "That is not a GitHub user name.");
      if (!["viewer", "contributor", "editor", "administrator"].includes(role)) throw new LibraryError("role.unknown", "Choose Viewer, Contributor, Editor or Administrator.");
      const admins = new Set((remote.manifest?.administrators?.length ? remote.manifest.administrators : [remote.manifest?.created?.by]).filter(Boolean).map((a) => a.toLowerCase()));
      const wasAdmin = admins.has(key); const willBeAdmin = role === "administrator" && active;
      if (wasAdmin && !willBeAdmin && admins.size === 1) throw new LibraryError("role.lastAdmin", "The library must keep at least one Administrator.");
      const old = remote.contributors.get(key);
      const record = { login: key, name: String(name || old?.name || key).slice(0, 80), role, active: Boolean(active), added: old?.added ?? this.now(), addedBy: old?.addedBy ?? this.author.login, updated: this.now(), updatedBy: this.author.login };
      const path = PATHS.contributor(key); const files = new Map([[path, { path, text: `${JSON.stringify(record, null, 1)}\n` }]]);
      if (wasAdmin !== willBeAdmin) { if (willBeAdmin) admins.add(key); else admins.delete(key); const manifest = { ...clone(remote.manifest), administrators: [...admins].sort() }; files.set(MANIFEST_PATH, { path: MANIFEST_PATH, text: `${JSON.stringify(manifest, null, 1)}\n` }); }
      return { files, message: `Set ${key} to ${role}${active ? "" : " (inactive)"} (${this.author.login})`, result: { contributor: record } };
    });
  }
}

/**
 * Publications waiting for a connection. Holds requests (which document, which options), never
 * content: a queued publication is rebuilt from the document as it is when the upload happens, and
 * checked against the library's current revision first.
 */
export class PublishQueue {
  constructor({ read, write }) { this.read = read; this.write = write; }
  list() { const v = this.read(); return Array.isArray(v) ? v.map((x) => ({ ...x })) : []; }
  async add(item) {
    const list = this.list().filter((q) => q.uuid !== item.uuid);
    list.push({ ...item, queuedAt: item.queuedAt ?? new Date().toISOString(), attempts: item.attempts ?? 0, lastError: item.lastError ?? null, needsReview: false });
    await this.write(list); return list.length;
  }
  async remove(uuid) { await this.write(this.list().filter((q) => q.uuid !== uuid)); }
  async fail(uuid, error, { needsReview = false } = {}) { await this.write(this.list().map((q) => (q.uuid === uuid ? { ...q, attempts: q.attempts + 1, lastError: String(error?.message ?? error).slice(0, 300), needsReview } : q))); }
}

/** Is this failure one that waiting for a connection will cure? */
export const isOfflineError = (error) => ["github.offline", "github.rateLimited", "auth.offline", "auth.relayDown"].includes(error?.code);
export const hashBytes = (bytes) => sha256Hex(bytes);
