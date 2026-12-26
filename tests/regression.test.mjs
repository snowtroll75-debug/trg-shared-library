import test from "node:test"; import assert from "node:assert/strict";
import { READ_AHEAD, SyncEngine, JobLock } from "../module/sync.mjs";
import { GitHubClient } from "../module/github.mjs";
import { goblin, installation, seeded, FakePacks, FakeAssets, MODULES } from "./fakes.mjs";

const creature = (i) => { const g = goblin(); g._id = `regr${String(i).padStart(12, "0")}`; g.name = `Regression ${i}`; g.prototypeToken.name = g.name; return g; };
const req = (source) => ({ source, documentType: "Actor", pack: "npcs", mode: "new", meta: { description: "", tags: "", notes: "" }, options: {} });

/** A second installation whose requests to GitHub take a moment, so overlap can be seen. */
function slowInstallation(gh, { failBlob = null } = {}) {
  const seen = { now: 0, most: 0, order: [] };
  const fetch = async (url, init = {}) => {
    const blob = /\/git\/blobs\/\w+$/.test(String(url)) && (init.method ?? "GET") === "GET";
    if (blob) { seen.now += 1; seen.most = Math.max(seen.most, seen.now); await new Promise((r) => setTimeout(r, 5)); seen.now -= 1; if (failBlob?.(String(url))) return gh.fetch(String(url).replace(/\w+$/, "nosuchblob"), init); }
    return gh.fetch(url, init);
  };
  const github = new GitHubClient({ fetch, token: async () => gh.validToken, repo: () => ({ owner: "o", name: "r", branch: "main" }), sleep: async () => {} });
  const packs = new FakePacks(); const assets = new FakeAssets(); const store = { v: null };
  const write = packs.write.bind(packs); packs.write = async (pack, docs, type) => { for (const d of docs) seen.order.push(d.name); return write(pack, docs, type); };
  const sync = new SyncEngine({ github, packs, assets, settings: () => ({ downloadNew: true, applyUpdates: true, localDeletion: false, downloadArtwork: true, dependencyChecks: true }), environment: () => ({ system: { id: "trg-prime", version: "3.721.99" }, modules: new Map(MODULES.map((m) => [m.id, m])), hasCompendium: () => true }), lock: new JobLock({ read: () => store.v, write: async (v) => { store.v = v; }, owner: "gm-b" }) });
  return { sync, packs, seen };
}

test("synchronisation asks GitHub for a few entries at once, never more than the limit, and stores them in order", async () => {
  const gh = seeded(); const a = installation(gh);
  const out = await a.publisher.publish(Array.from({ length: 14 }, (_, i) => req(creature(i))));
  assert.equal(out.published.length, 14);
  const b = slowInstallation(gh);
  const result = await b.sync.run();
  assert.equal(result.ok, true); assert.equal(result.added.length, 14); assert.equal(result.failed.length, 0);
  assert.ok(b.seen.most > 1, `requests overlapped (most at once: ${b.seen.most})`);
  assert.ok(b.seen.most <= READ_AHEAD, `never more than ${READ_AHEAD} at once (saw ${b.seen.most})`);
  assert.equal(b.packs.docs.size, 14);
  assert.deepEqual(b.seen.order, result.added.map((r) => r.name), "stored one at a time, in the planned order");
});

test("one entry that cannot be fetched fails alone; the entries requested alongside it still arrive", async () => {
  const gh = seeded(); const a = installation(gh);
  await a.publisher.publish(Array.from({ length: 9 }, (_, i) => req(creature(i))));
  let n = 0; const b = slowInstallation(gh, { failBlob: () => (n += 1) === 3 });
  const result = await b.sync.run();
  assert.equal(result.failed.length, 1); assert.equal(result.added.length, 8); assert.equal(b.packs.docs.size, 8);
  const again = slowInstallation(gh); again.packs.docs = b.packs.docs;
  const second = await again.sync.run();
  assert.equal(second.added.length, 1, "the next synchronisation fetches the one that was missed"); assert.equal(again.packs.docs.size, 9);
});

test("cancelling stops storing at once, even with entries already on request", async () => {
  const gh = seeded(); const a = installation(gh);
  await a.publisher.publish(Array.from({ length: 12 }, (_, i) => req(creature(i))));
  const b = slowInstallation(gh); const controller = new AbortController();
  const result = await b.sync.run({ signal: controller.signal, onProgress: ({ done }) => { if (done === 2) controller.abort(); } });
  assert.equal(result.cancelled, true); assert.equal(b.packs.docs.size, 2, "nothing stored after the cancel");
});
