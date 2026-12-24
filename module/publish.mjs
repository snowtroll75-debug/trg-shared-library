/**
 * Publishing. Builds a shared entry from a document and writes it, its artwork and the content
 * index to the library as ONE commit. If another Gamesmaster published in the meantime the commit
 * is refused; everything is then re-read and re-checked against the new state and tried again, so
 * no publication is ever lost or written blind.
 */
import { SYSTEM_ID } from "./constants.mjs";
import { bytesToBase64, canonical, checksumOf, clone, isSharedId, newSharedId, sha256Hex } from "./ids.mjs";
import { ENTRY_FORMAT, MANIFEST_PATH, SCHEMA_VERSION, checkManifest, entryPath, entryText, newManifest, packByKey, packsFor, parseAssetPath, parseEntryPath, validateEntry } from "./schema.mjs";
import { sanitise, summarise } from "./serialise.mjs";
import { prepareAssets } from "./assets.mjs";
import { collectDependencies } from "./dependencies.mjs";
import { LibraryError, log } from "./log.mjs";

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
  const deps = collectDependencies(document, { report, assets: art.assets, artModules: art.modules, system: context.system, modules: context.modules ?? [] });
  const facts = summarise(document, documentType);
  const checksum = await checksumOf(document);
  const date = now();
  const version = mode === "update" && previous ? bumpVersion(previous.version, meta.bump) : "1.0.0";
  const revision = mode === "update" && previous ? previous.revision + 1 : 1;
  const history = mode === "update" && previous ? clone(previous.revisions) : [];
  history.push({ revision, version, date, by: author.login, notes: String(meta.notes ?? "").trim().slice(0, 2000) || (revision === 1 ? "First publication." : ""), checksum });
  const entry = {
    format: ENTRY_FORMAT, schemaVersion: SCHEMA_VERSION, id, documentType, type: source.type ?? documentType, pack, name: document.name,
    meta: {
      description: String(meta.description ?? "").trim().slice(0, 4000), category: spec.label.replace(/^Shared /, ""),
      level: meta.level ?? facts.storedLevel ?? null, effectiveLevel: meta.effectiveLevel ?? facts.effectiveLevel ?? null, designPoints: meta.designPoints ?? facts.designPoints ?? null,
      traits: facts.traits, source: String(meta.source ?? facts.source ?? "").trim().slice(0, 200), tags: tidyList(meta.tags),
      visibility: "library", status: meta.status === "draft" ? "draft" : "published"
    },
    author: mode === "update" && previous ? previous.author : { login: author.login, id: author.id ?? null, name: author.name ?? author.login },
    owner: mode === "update" && previous ? previous.owner ?? previous.author.login : author.login,
    origin: mode === "update" && previous ? previous.origin : { documentId: report.originalId, repository: context.repository ?? null, created: date },
    parent: mode === "variant" && parent ? { id: parent.id, revision: parent.revision ?? null, version: parent.version ?? null } : previous?.parent ?? null,
    version, revision, revisions: history, updated: date, updatedBy: author.login,
    system: { id: SYSTEM_ID, version: context.system.version },
    requires: opts.dependencies ? deps.requires : deps.requires.filter((r) => r.kind === "system"),
    dependencies: opts.dependencies ? deps.dependencies : deps.dependencies.filter((d) => d.kind === "asset"),
    assets: art.assets.map(({ sha256, ext, path, role, bytes, original }) => ({ sha256, ext, path, role, bytes: bytes ?? null, original: original ?? null })),
    options: { state: opts.state, gmNotes: opts.gmNotes, embeddedItems: opts.embeddedItems, effects: opts.effects },
    contents: { items: facts.items, spells: facts.spells, feats: facts.feats, abilities: facts.abilities, equipment: facts.equipment, effects: facts.effects, pages: facts.pages, results: facts.results },
    checksum, document
  };
  const path = entryPath(pack, id);
  await validateEntry(entry, { path });
  const text = entryText(entry);
  return { entry, path, text, uploads: art.uploads, report, issues: art.issues, facts, dependencies: deps };
}

export function indexRow(entry, path) {
  return { path, name: entry.name, documentType: entry.documentType, type: entry.type, pack: entry.pack, version: entry.version, revision: entry.revision, author: entry.author.login, owner: entry.owner, updated: entry.updated, level: entry.meta.level, tags: entry.meta.tags, status: entry.meta.status, parent: entry.parent?.id ?? null, checksum: entry.checksum, requires: entry.requires.filter((r) => r.kind === "module" && !r.optional).map((r) => r.id), shared: entry.dependencies.filter((d) => d.kind === "shared" && !d.optional).map((d) => d.id) };
}

/** Entries with the same name and type under a different shared ID: a warning, never an identity. */
export function findSameName(rows, { name, type, id }) {
  const wanted = String(name).trim().toLowerCase();
  return Object.entries(rows ?? {}).filter(([otherId, r]) => otherId !== id && r.type === type && String(r.name).trim().toLowerCase() === wanted).map(([otherId, r]) => ({ id: otherId, ...r }));
}

export class Publisher {
  constructor({ github, author, context, io, now = () => new Date().toISOString() }) { Object.assign(this, { github, author, context, io, now }); }

  /** The library as it stands: head, files, manifest, index. */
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
    const assets = new Map(); const entries = new Map();
    for (const f of tree.files) { const a = parseAssetPath(f.path); if (a) assets.set(a.sha256, f.path); const e = parseEntryPath(f.path); if (e) entries.set(e.id, { ...e, path: f.path, sha: f.sha }); }
    return { head, byPath, manifest, index, assets, entries };
  }

  /**
   * Publish one or more documents as a single commit.
   * @param {object[]} requests  { source, documentType, pack, mode, id?, baseRevision?, parent?, meta, options }
   * @returns {{commit:string|null, published:object[], attempts:number, unchanged:object[]}}
   */
  async publish(requests, { onProgress = () => {}, signal = null } = {}) {
    for (const r of requests) if (r.mode !== "update" && !r.id) r.id = newSharedId();
    let lastError = null;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      if (signal?.aborted) throw new LibraryError("publish.cancelled", "Publishing was cancelled. Nothing was uploaded.");
      onProgress({ stage: "reading", attempt });
      const remote = await this.remote();
      const files = new Map(); const published = []; const unchanged = [];
      const index = clone(remote.index); index.schemaVersion = SCHEMA_VERSION; index.entries ??= {}; index.assets ??= {};
      // Documents published together may link to one another: their IDs are known before any is built.
      const batch = new Map(requests.filter((r) => r.source?._id).map((r) => [`${r.documentType}.${r.source._id}`, { pack: r.pack, id: r.id }]));
      const sharedFor = (type, docId) => batch.get(`${type}.${docId}`) ?? this.context.sharedFor?.(type, docId) ?? null;
      const assetsNow = new Map(remote.assets);
      for (const request of requests) {
        const where = remote.entries.get(request.id) ?? null;
        let previous = null;
        if (request.mode === "update") {
          if (!where) throw new LibraryError("publish.gone", `"${request.source.name}" is no longer in the library, so it cannot be updated. Publish it as a new entry or a variant instead.`);
          previous = await this.github.json(where.path, remote.head);
          await validateEntry(previous, { path: where.path });
          if ((previous.owner ?? previous.author.login) !== this.author.login) throw new LibraryError("publish.notOwner", `"${previous.name}" belongs to ${previous.author.name ?? previous.author.login}. Publish your version as a variant instead.`);
          if (request.baseRevision != null && previous.revision !== request.baseRevision) {
            const error = new LibraryError("publish.conflict", `"${previous.name}" has changed in the library since your copy was taken (revision ${previous.revision}, yours was based on ${request.baseRevision}). Nothing was uploaded.`, { recovery: "Synchronise, compare the two, then update again or publish a variant." });
            error.remoteRevision = previous.revision; throw error;
          }
        } else if (where) throw new LibraryError("publish.idTaken", "That shared ID is already in use. Nothing was uploaded.");
        const built = await buildPublication({ ...request, previous, author: this.author, context: { ...this.context, sharedFor }, io: this.io, existingAssets: assetsNow, now: this.now });
        if (previous && previous.checksum === built.entry.checksum && previous.pack === built.entry.pack && canonical(previous.meta) === canonical(built.entry.meta)) { unchanged.push({ id: request.id, name: previous.name }); continue; }
        files.set(built.path, { path: built.path, text: built.text });
        if (where && where.path !== built.path) files.set(where.path, { path: where.path, remove: true });
        for (const up of built.uploads) { files.set(up.path, { path: up.path, base64: bytesToBase64(up.bytes) }); const a = parseAssetPath(up.path); assetsNow.set(a.sha256, up.path); }
        for (const a of built.entry.assets) index.assets[a.sha256] = a.path;
        index.entries[request.id] = indexRow(built.entry, built.path);
        published.push({ id: request.id, name: built.entry.name, pack: built.entry.pack, path: built.path, revision: built.entry.revision, version: built.entry.version, checksum: built.entry.checksum, documentType: built.entry.documentType, issues: built.issues, sourceId: built.report.originalId, uploads: built.uploads.length });
      }
      if (!published.length) return { commit: null, published, unchanged, attempts: attempt };
      if (!remote.manifest) files.set(MANIFEST_PATH, { path: MANIFEST_PATH, text: `${JSON.stringify(newManifest({ by: this.author.login, date: this.now() }), null, 1)}\n` });
      index.updated = this.now();
      files.set(INDEX_PATH, { path: INDEX_PATH, text: `${JSON.stringify(index, null, 1)}\n` });
      const names = published.map((p) => p.name);
      const message = `${requests[0].mode === "update" ? "Update" : "Publish"} ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} (${this.author.login})`;
      onProgress({ stage: "uploading", attempt, files: files.size });
      try {
        const commit = await this.github.commitFiles({ parent: remote.head, files: [...files.values()], message });
        log.info(`published ${published.length} entr${published.length === 1 ? "y" : "ies"} in commit ${commit.slice(0, 7)} (attempt ${attempt})`);
        return { commit, published, unchanged, attempts: attempt };
      } catch (error) {
        if (error.code !== "github.conflict") throw error;
        lastError = error; log.info("the library moved while publishing; re-reading and trying again");
      }
    }
    throw new LibraryError("publish.busy", "The library kept changing while this was being published. Nothing was uploaded.", { cause: lastError, recovery: "Try again in a moment." });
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
