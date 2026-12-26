/**
 * Performance measurement with synthetic entries (brief section 36). Not part of `npm test`.
 *   node --expose-gc tools/perf.mjs [count]
 * Runs the real publisher, synchroniser and search against the in-memory stand-in for GitHub used by the tests.
 * It measures this module's own work. It does NOT measure GitHub's response times, Foundry's compendium writes or a browser.
 */
import { performance } from "node:perf_hooks";
import { goblin, png, installation, seeded } from "../tests/fakes.mjs";
import { INDEX_PATH } from "../module/publish.mjs";
import { search, emptyQuery, available } from "../module/search.mjs";

const N = Number(process.argv[2] ?? 1000); const BATCH = 50;
const mem = () => { globalThis.gc?.(); return Math.round(process.memoryUsage().heapUsed / 1048576); };
const time = async (fn) => { const t = performance.now(); const v = await fn(); return [Math.round(performance.now() - t), v]; };
const out = {};
const gh = seeded(); const ART = { "worlds/a/art/shared.png": png(1) };
const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", name: "GM B" });
const base = mem();
function creature(i) { const g = goblin(); g._id = `synth${String(i).padStart(11, "0")}`; g.name = `Synthetic Creature ${i}`; g.prototypeToken.name = g.name; g.img = "worlds/a/art/shared.png"; g.system.gm = { ...(g.system.gm ?? {}), challenge: (i % 20) + 1 }; return g; }
const req = (source, i) => ({ source, documentType: "Actor", pack: "npcs", mode: "new", meta: { description: `Number ${i}`, tags: i % 2 ? "odd, synthetic" : "even, synthetic", notes: "" }, options: {} });

let calls = gh.calls.length;
const [tPublish] = await time(async () => { for (let i = 0; i < N; i += BATCH) { const batch = []; for (let j = i; j < Math.min(N, i + BATCH); j += 1) batch.push(req(creature(j), j)); const r = await a.publisher.publish(batch); if (r.published.length !== batch.length) throw new Error(`batch at ${i}: ${JSON.stringify(r.failed ?? r).slice(0, 300)}`); } });
out.publish = { entries: N, batches: Math.ceil(N / BATCH), ms: tPublish, requests: gh.calls.length - calls };
const repo = gh.files(); const assets = Object.keys(repo).filter((p) => p.startsWith("assets/"));
out.repository = { files: Object.keys(repo).length, artworkFiles: assets.length, artworkNote: `${N} entries all use one picture`, indexBytes: repo[INDEX_PATH].length, bytes: Object.values(repo).reduce((n, v) => n + v.length, 0) };

calls = gh.calls.length;
const [tFirst, first] = await time(() => b.sync.run());
out.initialSync = { ms: tFirst, ok: first.ok, added: first.added.length, failed: first.failed.length, requests: gh.calls.length - calls, artworkDownloaded: first.artwork?.downloaded };
calls = gh.calls.length;
const [tNone, none] = await time(() => b.sync.run());
out.syncNothingChanged = { ms: tNone, ok: none.ok, added: none.added.length, updated: none.updated.length, requests: gh.calls.length - calls };
await a.publisher.publish([req(creature(N + 1), N + 1)]);
calls = gh.calls.length;
const [tOne, one] = await time(() => b.sync.run());
out.incrementalSyncOneNew = { ms: tOne, ok: one.ok, added: one.added.length, requests: gh.calls.length - calls };

const rows = JSON.parse(gh.files()[INDEX_PATH]).entries ?? JSON.parse(gh.files()[INDEX_PATH]);
const list = Array.isArray(rows) ? rows : Object.values(rows);
const runs = (q, n = 50) => { const t = performance.now(); let hits = 0; for (let i = 0; i < n; i += 1) hits = search(list, q).length; return { hits, msEach: +((performance.now() - t) / n).toFixed(2) }; };
out.search = { rows: list.length, text: runs({ ...emptyQuery(), text: "creature 77" }), tagAndSort: runs({ ...emptyQuery(), tag: "odd", sort: "updated", dir: "desc" }), facet: runs({ ...emptyQuery(), kind: "", facets: { el: { min: 5, max: 9 } } }), filterOptions: (() => { const t = performance.now(); for (let i = 0; i < 20; i += 1) available(list, ""); return { msEach: +((performance.now() - t) / 20).toFixed(2) }; })() };
out.memory = { baseMB: base, afterMB: mem(), note: "Node heap holding BOTH installations and the fake GitHub; not Foundry's memory" };
console.log(JSON.stringify(out, null, 1));
