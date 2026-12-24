/** Stand-ins for the Foundry side: shared compendia, the artwork folder and a small PNG. */
import fs from "node:fs";
import { GitHubClient } from "../module/github.mjs";
import { FakeGitHub } from "./helpers.mjs";
import { Publisher } from "../module/publish.mjs";
import { SyncEngine, JobLock } from "../module/sync.mjs";
import { sha256Hex } from "../module/ids.mjs";

export const goblin = () => JSON.parse(fs.readFileSync(new URL("./fixtures/goblin-warrior.json", import.meta.url), "utf8"));
/** A valid 1×1 transparent PNG, with `n` varying one byte in a text chunk so different `n` give different pictures. */
export function png(n = 0) { const b = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"); return new Uint8Array(Buffer.concat([b, Buffer.from([n])])); }

export class FakePacks {
  constructor() { this.docs = new Map(); this.writes = 0; }
  async localIndex() { const m = new Map(); for (const d of this.docs.values()) { const e = d.flags["trg-shared-library"].entry; m.set(e.id, { pack: e.pack, blobSha: e.blobSha, revision: e.revision, name: d.name, incomplete: e.incomplete }); } return m; }
  async write(pack, docs) { for (const d of docs) { this.docs.set(d._id, JSON.parse(JSON.stringify({ ...d, __pack: pack }))); this.writes += 1; } }
  async remove(pack, ids) { for (const id of ids) if (this.docs.get(id)?.__pack === pack) this.docs.delete(id); }
}
export class FakeAssets {
  constructor() { this.files = new Map(); }
  async list() { return new Set(this.files.keys()); }
  async store(sha, ext, bytes) { this.files.set(sha, { ext, bytes }); }
}
export const MODULES = [
  { id: "fiends-and-fables-prime", title: "Fiends & Fables Prime", version: "0.50.6", active: true, trg: true },
  { id: "trg-eldritch-arts", title: "Eldritch Arts", version: "0.19.0", active: true, trg: true }
];
export function client(gh, token = gh.validToken) { return new GitHubClient({ fetch: (...a) => gh.fetch(...a), token: async () => token, repo: () => ({ owner: "o", name: "r", branch: "main" }), sleep: async () => {} }); }

/** One Gamesmaster's installation: own files, own compendia, own artwork folder, one shared GitHub. */
export function installation(gh, { login = "gm-a", name = "GM A", modules = MODULES, files = {}, settings = {}, lockStore = { v: null } } = {}) {
  const github = client(gh);
  const packs = new FakePacks(); const assets = new FakeAssets(); const world = new Map();
  const io = { read: async (path) => files[path] ?? (assets.files.get(path.split("/").pop().split(".")[0])?.bytes ?? null), hash: (b) => sha256Hex(b) };
  let t = Date.parse("2026-12-24T10:00:00Z");
  const context = { system: { id: "trg-prime", version: "3.721.99" }, modules, repository: "o/r", sharedFor: (type, id) => world.get(`${type}.${id}`) ?? null };
  const publisher = new Publisher({ github, author: { login, id: 1, name }, context, io, now: () => new Date((t += 1000)).toISOString() });
  const lock = new JobLock({ read: () => lockStore.v, write: async (v) => { lockStore.v = v; }, owner: login });
  const env = () => ({ system: context.system, modules: new Map(modules.map((m) => [m.id, m])), hasCompendium: (d) => (d.package === "trg-prime" || modules.some((m) => m.id === d.package && m.active) ? true : false) });
  const sync = new SyncEngine({ github, packs, assets, settings: () => ({ downloadNew: true, applyUpdates: true, localDeletion: false, downloadArtwork: true, dependencyChecks: true, ...settings }), environment: env, lock });
  return { github, packs, assets, io, publisher, sync, lock, world, files, context };
}
/**
 * A library that gm-a initialised (so gm-a is its administrator), with gm-b a Contributor.
 * Pass `roles` to add others, or `bare: true` for a repository nobody has published to yet.
 */
export function seeded({ roles = {}, bare = false } = {}) {
  const gh = new FakeGitHub();
  const files = { "README.md": "# data" };
  if (!bare) {
    files["manifest.json"] = JSON.stringify({ library: "TRG Prime – Shared Library", schemaVersion: 1, system: "trg-prime", created: { by: "gm-a", date: "2026-12-24T09:00:00Z" } });
    for (const [login, role] of Object.entries({ "gm-b": "contributor", ...roles })) files[`contributors/${login}.json`] = JSON.stringify({ login, name: login, role, active: true });
  }
  gh.seed(files);
  return gh;
}
