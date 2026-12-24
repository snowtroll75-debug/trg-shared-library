import test from "node:test"; import assert from "node:assert/strict";
import { bumpVersion, findSameName, PublishQueue, isOfflineError, INDEX_PATH } from "../module/publish.mjs";
import { planSync, describeChanges, JobLock } from "../module/sync.mjs";
import { sanitise } from "../module/serialise.mjs";
import { sha256Hex, clone } from "../module/ids.mjs";
import { response } from "./helpers.mjs";
import { goblin, png, installation, seeded, MODULES } from "./fakes.mjs";

const M = "trg-shared-library";
/** GM A's home-made NPC: custom portrait and token, a magical weapon, a spell, an ability with automation flags. */
function customNpc(name = "Captain Veyra") {
  const g = goblin(); g._id = "worldActorAAAAAA"; g.name = name; g.prototypeToken.name = name;
  g.img = "worlds/a/art/veyra.png"; g.prototypeToken.texture.src = "worlds/a/art/veyra-token.png";
  g.system.resources.hp.value = 12;
  g.items.push({ _id: "magicSwordAAAAAA", name: "Emberfang", type: "weapon", img: "worlds/a/art/emberfang.png", system: { description: "A blade that burns.", traits: "Magical, Fire", loaded: true, reloadProgress: 0, usedQuickLoadThisRound: false, attackedThisTurn: true, damage: "1d8", itemLevel: 6 }, effects: [{ _id: "swordEffectAAAAA", name: "Emberfang: fire", changes: [{ key: "system.combat.attack.item", value: "1", mode: 2 }], duration: {}, statuses: [], flags: {} }], flags: { "trg-prime": { runeState: { potency: 1, runes: ["flaming"] }, specificItem: { key: "emberfang" } } }, _stats: { compendiumSource: null } });
  g.items.push({ _id: "spellAAAAAAAAAAA", name: "Cinder Bolt", type: "spell", img: "icons/magic/fire/projectile-fireball.webp", system: { level: 2, ppCost: 3, tradition: "arcane", prepared: true, sustained: true, traits: "Fire", description: "2d6 fire.", damage: "2d6" }, effects: [], flags: { "trg-prime": { spellAutomation: { save: "reflex", damageType: "fire" } } }, _stats: { compendiumSource: "Compendium.trg-eldritch-arts.ea-spells.Item.spellSourceAAAAA" } });
  return g;
}
const ART = { "worlds/a/art/veyra.png": png(1), "worlds/a/art/veyra-token.png": png(2), "worlds/a/art/emberfang.png": png(3) };
const req = (source, over = {}) => ({ source, documentType: "Actor", pack: "npcs", mode: "new", meta: { description: "A mercenary captain.", tags: "mercenary, fire", notes: "" }, options: {}, ...over });
const flag = (doc) => doc.flags[M].entry;

test("A publishes an NPC with custom art, a magical weapon, a spell and abilities; B synchronises and receives it mechanically identical", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", name: "GM B" });
  const source = customNpc();
  const out = await a.publisher.publish([req(source)]);
  assert.equal(out.published.length, 1); assert.equal(out.attempts, 1);
  const id = out.published[0].id; assert.notEqual(id, source._id, "the shared ID is not the world ID");
  const repo = gh.files();
  assert.ok(repo[`actors/npcs/${id}.json`] && repo["manifest.json"] && repo[INDEX_PATH] && repo["README.md"], "entry, manifest and index written; existing files kept");
  assert.equal(Object.keys(repo).filter((p) => p.startsWith("assets/")).length, 3);
  assert.equal(gh.commits.get(gh.head).parents.length, 1, "one commit");
  assert.ok(!JSON.stringify(repo).includes("worldActorAAAAAA") || JSON.parse(repo[`actors/npcs/${id}.json`]).origin.documentId === "worldActorAAAAAA");

  const check = await b.sync.check(); assert.equal(check.plan.add.length, 1);
  assert.equal(describeChanges({ added: check.plan.add }), "1 new NPC.");
  const result = await b.sync.run();
  assert.equal(result.ok, true); assert.equal(result.added.length, 1); assert.equal(result.failed.length, 0); assert.equal(result.artwork.downloaded, 3);
  const got = b.packs.docs.get(id); assert.ok(got, "the compendium entry carries the shared ID as its ID"); assert.equal(got.__pack, "npcs");
  // Mechanics: everything except regenerated identifiers and temporary state is equal to the author's document.
  const want = sanitise(source, { documentType: "Actor", keepFlagScopes: MODULES.map((m) => m.id), self: { pack: "npcs", id } }).document;
  assert.deepEqual(got.system, want.system); assert.equal(got.system.resources.hp.value, 30, "published restored"); assert.equal(got.system.resources.hp.max, 30);
  assert.deepEqual(got.items.map((i) => i._id), source.items.map((i) => i._id), "embedded IDs kept, so grants and effects still point at their items");
  for (const [i, item] of want.items.entries()) { assert.deepEqual(got.items[i].system, item.system, item.name); assert.deepEqual(got.items[i].flags, item.flags, item.name); assert.deepEqual(got.items[i].effects, item.effects, item.name); }
  const sword = got.items.find((x) => x.name === "Emberfang"); assert.deepEqual(sword.flags["trg-prime"].runeState, { potency: 1, runes: ["flaming"] }); assert.equal(sword.effects[0].changes[0].key, "system.combat.attack.item"); assert.equal(sword.system.attackedThisTurn, false);
  const spell = got.items.find((x) => x.name === "Cinder Bolt"); assert.equal(spell.system.prepared, false); assert.equal(spell.flags["trg-prime"].spellAutomation.save, "reflex"); assert.equal(spell._stats.compendiumSource, "Compendium.trg-eldritch-arts.ea-spells.Item.spellSourceAAAAA");
  // Artwork: stored once on B's PC under its checksum, byte for byte, and the paths point there.
  const sha = await sha256Hex(ART["worlds/a/art/veyra.png"]);
  assert.equal(got.img, `trg-shared-library/assets/${sha}.png`); assert.deepEqual(Buffer.from(b.assets.files.get(sha).bytes), Buffer.from(ART["worlds/a/art/veyra.png"]));
  assert.match(got.prototypeToken.texture.src, /^trg-shared-library\/assets\/[0-9a-f]{64}\.png$/); assert.notEqual(got.prototypeToken.texture.src, got.img);
  assert.equal(flag(got).revision, 1); assert.equal(flag(got).author, "gm-a"); assert.equal(flag(got).unresolved, 0);
  assert.equal(got.ownership, undefined); assert.ok(!JSON.stringify(got).includes("worlds/a/"), "no path into A's world remains");
});

test("in reverse: B publishes a variant back; A's original is untouched and both exist", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", name: "GM B" });
  const first = await a.publisher.publish([req(customNpc())]); const id = first.published[0].id;
  await b.sync.run();
  const originalBlob = gh.files()[`actors/npcs/${id}.json`];
  // B imports it into the world (a new world ID, embedded IDs kept), changes it and publishes the variant.
  const copy = clone(b.packs.docs.get(id)); delete copy.__pack; copy._id = "worldActorBBBBBB"; copy.name = "Captain Veyra, Ashen"; copy.prototypeToken.name = copy.name; copy.system.resources.hp.max = 45; copy.system.resources.hp.value = 45;
  copy.flags[M] = { link: { id, revision: 1 } };
  const out = await b.publisher.publish([req(copy, { mode: "variant", parent: { id, revision: 1, version: "1.0.0" } })]);
  const variantId = out.published[0].id; assert.notEqual(variantId, id);
  assert.equal(out.published[0].uploads, 0, "the artwork is already in the library: nothing uploaded twice");
  assert.equal(gh.files()[`actors/npcs/${id}.json`], originalBlob, "the original entry is byte-for-byte unchanged");
  const variant = JSON.parse(gh.files()[`actors/npcs/${variantId}.json`]);
  assert.deepEqual(variant.parent, { id, revision: 1, version: "1.0.0" }); assert.equal(variant.author.login, "gm-b"); assert.equal(variant.document.system.resources.hp.max, 45);
  const back = await a.sync.run(); assert.equal(back.added.length, 2);
  assert.equal(a.packs.docs.get(id).system.resources.hp.max, 30); assert.equal(a.packs.docs.get(variantId).system.resources.hp.max, 45);
  assert.equal(flag(a.packs.docs.get(variantId)).parent, id);
  assert.equal(a.packs.docs.get(variantId).img, a.packs.docs.get(id).img, "the variant uses the same stored picture");
});

test("two documents with the same name are two entries, and the author is warned", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const one = await a.publisher.publish([req(customNpc("Bandit"))]);
  const index = JSON.parse(gh.files()[INDEX_PATH]);
  const same = findSameName(index.entries, { name: " bandit ", type: "npc", id: "NotYetPublished0" }); assert.equal(same.length, 1); assert.equal(same[0].id, one.published[0].id);
  assert.equal(findSameName(index.entries, { name: "Bandit", type: "npc", id: one.published[0].id }).length, 0, "an entry is not its own duplicate");
  const other = customNpc("Bandit"); other._id = "worldActorCCCCCC"; other.system.resources.hp.max = 99;
  const two = await b.publisher.publish([req(other)]);
  assert.notEqual(one.published[0].id, two.published[0].id);
  await a.sync.run();
  assert.equal(a.packs.docs.size, 2); assert.deepEqual([...a.packs.docs.values()].map((d) => d.system.resources.hp.max).sort(), [30, 99]);
});

test("two Gamesmasters publish at the same moment: neither is lost", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const mine = customNpc("From A"); const theirs = customNpc("From B"); theirs._id = "worldActorBBBBBB";
  let fired = 0;
  gh.onTree = async () => { fired += 1; gh.onTree = null; await b.publisher.publish([req(theirs)]); };
  const out = await a.publisher.publish([req(mine)]);
  assert.equal(fired, 1); assert.equal(out.attempts, 2, "A's first commit was refused and re-made on the new state");
  const index = JSON.parse(gh.files()[INDEX_PATH]);
  assert.deepEqual(Object.values(index.entries).map((e) => e.name).sort(), ["From A", "From B"]);
  assert.equal(Object.keys(gh.files()).filter((p) => p.startsWith("actors/npcs/")).length, 2);
  assert.equal(Object.keys(gh.files()).filter((p) => p.startsWith("assets/")).length, 3, "shared artwork stored once");
});

test("update: a new revision by the owner; another GM is refused; a stale copy is a conflict; no change is no commit", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const source = customNpc(); const { published: [p] } = await a.publisher.publish([req(source)]);
  const headBefore = gh.head;
  const same = await a.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 1 })]);
  assert.equal(same.commit, null); assert.equal(same.unchanged.length, 1); assert.equal(gh.head, headBefore);
  source.system.resources.hp.max = 36;
  const up = await a.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 1, meta: { notes: "Tougher.", bump: "minor" } })]);
  const entry = JSON.parse(gh.files()[`actors/npcs/${p.id}.json`]);
  assert.equal(up.published[0].revision, 2); assert.equal(entry.version, "1.1.0"); assert.equal(entry.revisions.length, 2); assert.equal(entry.revisions[1].notes, "Tougher."); assert.equal(entry.author.login, "gm-a");
  await assert.rejects(b.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 2 })]), (e) => e.code === "publish.notOwner" && /variant/.test(e.message));
  await assert.rejects(a.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 1 })]), (e) => e.code === "publish.conflict" && e.remoteRevision === 2);
  await assert.rejects(a.publisher.publish([req(source, { mode: "update", id: "GoneGoneGoneGone", baseRevision: 1 })]), (e) => e.code === "publish.gone");
  await assert.rejects(b.publisher.publish([req(Object.assign(customNpc("Squatter"), { _id: "worldActorZZZZZZ" }), { id: p.id })]), (e) => e.code === "publish.idTaken");
  assert.equal(JSON.parse(gh.files()[`actors/npcs/${p.id}.json`]).name, "Captain Veyra", "an existing shared ID can never be taken by a new entry");
  assert.equal(bumpVersion("1.2.3"), "1.2.4"); assert.equal(bumpVersion("1.2.3", "major"), "2.0.0");
  // Refiled under another category: the old file is removed in the same commit and B's compendia follow.
  await b.sync.run();
  await a.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 2, pack: "merchants" })]);
  assert.ok(!gh.files()[`actors/npcs/${p.id}.json`] && gh.files()[`actors/merchants/${p.id}.json`]);
  const r = await b.sync.run(); assert.equal(r.updated.length, 1); assert.equal(b.packs.docs.get(p.id).__pack, "merchants"); assert.equal(b.packs.docs.size, 1);
});

test("documents published together link to each other by shared ID", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART });
  const npc = customNpc(); npc.system.details.biography = "<p>Wields @UUID[Item.worldItemAAAAAAA]{Emberfang}.</p>";
  const item = { _id: "worldItemAAAAAAA", name: "Emberfang", type: "weapon", img: "worlds/a/art/emberfang.png", system: { description: "See @UUID[Actor.worldActorAAAAAA]{its owner}.", loaded: true }, effects: [], flags: {}, _stats: {} };
  const out = await a.publisher.publish([req(npc), req(item, { documentType: "Item", pack: "magical-items" })]);
  const [n, i] = out.published;
  const entryN = JSON.parse(gh.files()[n.path]); const entryI = JSON.parse(gh.files()[i.path]);
  assert.ok(entryN.document.system.details.biography.includes(`@UUID[Compendium.world.shared-magical-items.Item.${i.id}]`));
  assert.ok(entryI.document.system.description.includes(`@UUID[Compendium.world.shared-npcs.Actor.${n.id}]`), "a circular pair resolves");
  assert.ok(entryN.dependencies.some((d) => d.kind === "shared" && d.id === i.id && !d.optional));
  const b = installation(gh, { login: "gm-b" }); const r = await b.sync.run();
  assert.equal(r.added.length, 2); assert.equal(r.unresolved, 0);
});

test("a missing sourcebook, a link into the author's world and a missing picture are reported, not hidden", async () => {
  const gh = seeded(); const a = installation(gh, { files: { ...ART, "worlds/a/art/veyra.png": undefined } });
  const npc = customNpc(); npc.system.details.biography = "@UUID[JournalEntry.worldJournalAAAA]{Her diary}";
  const out = await a.publisher.publish([req(npc)]);
  assert.deepEqual(out.published[0].issues.map((x) => x.code), ["broken"]);
  const entry = JSON.parse(gh.files()[out.published[0].path]); assert.equal(entry.document.img, "icons/svg/mystery-man.svg");
  assert.ok(entry.dependencies.some((d) => d.kind === "world" && d.ref === "JournalEntry.worldJournalAAAA"));
  const b = installation(gh, { login: "gm-b", modules: [{ id: "trg-eldritch-arts", title: "Eldritch Arts", version: "0.19.0", active: true, trg: true }] });
  const r = await b.sync.run();
  assert.equal(r.added.length, 1, "the entry still arrives");
  const labels = r.unresolvedList[0].rows.map((x) => `${x.status}:${x.label}`);
  assert.ok(labels.includes("missing:Fiends & Fables Prime")); assert.ok(labels.includes("unresolved:JournalEntry.worldJournalAAAA"));
  assert.equal(flag(b.packs.docs.get(out.published[0].id)).unresolved, 2); assert.match(r.summary, /1 new NPC and 2 unresolved dependencies\./);
});

test("sync is incremental: a second run downloads nothing; one changed entry downloads one file", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const sources = [customNpc("One"), customNpc("Two"), customNpc("Three")]; sources.forEach((s, i) => { s._id = `worldActor00000${i}`; });
  const out = await a.publisher.publish(sources.map((s) => req(s)));
  const first = await b.sync.run(); assert.equal(first.added.length, 3); const writes = b.packs.writes;
  const second = await b.sync.run(); assert.equal(second.added.length + second.updated.length, 0); assert.equal(b.packs.writes, writes); assert.ok(second.requests <= 2, `requests: ${second.requests}`);
  sources[1].system.resources.hp.max = 50;
  await a.publisher.publish([req(sources[1], { mode: "update", id: out.published[1].id, baseRevision: 1 })]);
  const blobReads = () => gh.calls.filter((c) => c.method === "GET" && /\/git\/blobs\//.test(c.path)).length; const before = blobReads();
  const third = await b.sync.run();
  assert.deepEqual(third.updated.map((u) => u.name), ["Two"]); assert.equal(blobReads() - before, 1, "one entry file, and no artwork again"); assert.equal(third.artwork.reused, 3);
  assert.equal(b.packs.docs.get(out.published[1].id).system.resources.hp.max, 50); assert.equal(flag(b.packs.docs.get(out.published[1].id)).revision, 2);
});

test("an interrupted sync keeps what it finished and resumes with the rest", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const sources = Array.from({ length: 5 }, (_, i) => { const s = customNpc(`N${i}`); s._id = `worldActor00000${i}`; return s; });
  await a.publisher.publish(sources.map((s) => req(s)));
  const real = gh.fetch; let blobs = 0;
  gh.fetch = async (url, init) => { if (/\/git\/blobs\//.test(url) && (init?.method ?? "GET") === "GET") { blobs += 1; if (blobs > 7) throw new TypeError("Failed to fetch"); } return real(url, init); };
  const cut = await b.sync.run();
  assert.equal(cut.ok, false); assert.equal(cut.stoppedCode, "github.offline"); assert.ok(cut.added.length >= 1 && cut.added.length < 5, `applied ${cut.added.length}`);
  for (const d of b.packs.docs.values()) assert.ok(d.items.length >= 14 && flag(d).checksum, "every applied entry is whole");
  assert.equal(b.lock.read(), null, "the lock is released after a failure");
  gh.fetch = real;
  const rest = await b.sync.run(); assert.equal(rest.ok, true); assert.equal(b.packs.docs.size, 5); assert.equal(rest.added.length + rest.updated.length, 5 - cut.added.length);
});

test("a damaged or hand-edited file in the library is refused; everything else is applied", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const s1 = customNpc("Good"); const s2 = customNpc("Tampered"); s2._id = "worldActor000002";
  const out = await a.publisher.publish([req(s1), req(s2)]);
  const bad = JSON.parse(gh.files()[out.published[1].path]); bad.document.system.resources.hp.max = 9999;
  const evil = { ...JSON.parse(gh.files()[out.published[0].path]), id: "EvilEvilEvilEvil" };
  await a.github.commitFiles({ parent: gh.head, message: "hand edit", files: [{ path: out.published[1].path, text: JSON.stringify(bad) }, { path: "actors/npcs/EvilEvilEvilEvi1.json", text: JSON.stringify(evil) }, { path: "actors/npcs/BrokenJson000001.json", text: "{nope" }, { path: "actors/npcs/run-me.js", text: "alert(1)" }] });
  const r = await b.sync.run();
  assert.deepEqual(r.added.map((x) => x.name), ["Good"]);
  assert.deepEqual(r.failed.map((f) => f.code).sort(), ["data.badJson", "data.checksum", "data.path"]);
  assert.equal(b.packs.docs.size, 1); assert.ok(![...b.packs.docs.values()].some((d) => d.system.resources.hp.max === 9999));
});

test("artwork that is damaged or not a picture is not stored; a placeholder is used and the entry is retried", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const out = await a.publisher.publish([req(customNpc())]); const entry = JSON.parse(gh.files()[out.published[0].path]);
  const portrait = entry.assets.find((x) => x.role === "portraits");
  await a.github.commitFiles({ parent: gh.head, message: "swap", files: [{ path: portrait.path, base64: Buffer.from("MZ this is a program").toString("base64") }] });
  const r = await b.sync.run();
  assert.equal(r.artwork.missing, 1); assert.equal(r.artwork.downloaded, 2);
  const doc = b.packs.docs.get(entry.id); assert.equal(doc.img, "icons/svg/mystery-man.svg"); assert.equal(flag(doc).incomplete, true); assert.equal(b.assets.files.size, 2);
  // A real picture, but not the one the entry names: refused on its checksum.
  await a.github.commitFiles({ parent: gh.head, message: "wrong picture", files: [{ path: portrait.path, base64: Buffer.from(png(99)).toString("base64") }] });
  const c = installation(gh, { login: "gm-c" }); const wrong = await c.sync.run();
  assert.equal(wrong.artwork.missing, 1); assert.equal(c.assets.files.size, 2); assert.ok(!c.assets.files.has(portrait.sha256)); assert.equal(c.packs.docs.get(entry.id).img, "icons/svg/mystery-man.svg");
  await a.github.commitFiles({ parent: gh.head, message: "restore", files: [{ path: portrait.path, base64: Buffer.from(ART["worlds/a/art/veyra.png"]).toString("base64") }] });
  const again = await b.sync.run(); assert.equal(again.updated.length, 1); assert.equal(b.packs.docs.get(entry.id).img, `trg-shared-library/assets/${portrait.sha256}.png`); assert.equal(flag(b.packs.docs.get(entry.id)).incomplete, false);
});

test("settings hold back what the Gamesmaster has not asked for; archived entries stay unless deletion is on", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART });
  const s1 = customNpc("Stays"); const out = await a.publisher.publish([req(s1)]);
  const cautious = installation(gh, { login: "gm-b", settings: { downloadNew: false } });
  const held = await cautious.sync.run(); assert.equal(held.added.length, 0); assert.equal(held.held.length, 1); assert.equal(cautious.packs.docs.size, 0);
  const asked = await cautious.sync.run({ includeHeld: true }); assert.equal(asked.added.length, 1);
  const b = installation(gh, { login: "gm-c" }); await b.sync.run();
  const noArt = installation(gh, { login: "gm-d", settings: { downloadArtwork: false } }); const na = await noArt.sync.run(); assert.equal(noArt.assets.files.size, 0); assert.equal(na.added.length, 1); assert.equal(flag(noArt.packs.docs.get(out.published[0].id)).incomplete, false);
  await a.github.commitFiles({ parent: gh.head, message: "archive", files: [{ path: out.published[0].path, remove: true }] });
  const kept = await b.sync.run(); assert.equal(kept.removed.length, 0); assert.equal(kept.archived.length, 1); assert.equal(b.packs.docs.size, 1);
  const strict = installation(gh, { login: "gm-e", settings: { localDeletion: true } }); strict.packs.docs = new Map(b.packs.docs);
  const gone = await strict.sync.run(); assert.equal(gone.removed.length, 1); assert.equal(strict.packs.docs.size, 0);
});

test("one category or one entry can be synchronised by itself", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const item = { _id: "worldItemAAAAAAA", name: "Emberfang", type: "weapon", img: "icons/svg/sword.svg", system: { loaded: true }, effects: [], flags: {}, _stats: {} };
  const out = await a.publisher.publish([req(customNpc("X")), req(customNpc("Y"), { pack: "merchants" }), req(item, { documentType: "Item", pack: "weapons" })]);
  const cat = await b.sync.run({ filter: { packs: ["weapons"] } }); assert.deepEqual(cat.added.map((x) => x.name), ["Emberfang"]); assert.equal(cat.archived.length, 0);
  const one = await b.sync.run({ filter: { ids: [out.published[1].id] } }); assert.deepEqual(one.added.map((x) => x.name), ["Y"]);
  const full = await b.sync.run(); assert.deepEqual(full.added.map((x) => x.name), ["X"]); assert.equal(b.packs.docs.size, 3);
});

test("one job per world: a second Gamesmaster client is refused while the first runs; a dead holder's lock expires; cancelling is safe", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); await a.publisher.publish([req(customNpc("P")), req(Object.assign(customNpc("Q"), { _id: "worldActor000002" }))]);
  const lockStore = { v: null }; const b1 = installation(gh, { login: "gm-b", lockStore }); const b2 = installation(gh, { login: "gm-b-second-tab", lockStore }); b2.packs = b1.packs;
  let other = null;
  b1.sync.pause = async () => { other ??= await b2.sync.run(); };
  const r = await b1.sync.run();
  assert.equal(r.added.length, 2); assert.equal(other.busy, true); assert.match(other.reason, /Another Gamesmaster/); assert.equal(lockStore.v, null);
  let t = 1_000_000; const store = { v: { owner: "crashed", by: "crashed", job: "sync", at: t } };
  const lock = new JobLock({ read: () => store.v, write: async (v) => { store.v = v; }, owner: "me", now: () => t, ttl: 120_000 });
  assert.equal((await lock.acquire()).ok, false); t += 121_000; assert.equal((await lock.acquire()).ok, true); await lock.release(); assert.equal(store.v, null);
  // A lock lost to a simultaneous writer is noticed after the settle pause.
  const race = { v: null }; const loser = new JobLock({ read: () => race.v, write: async (v) => { race.v = v; }, owner: "loser", settle: async () => { race.v = { owner: "winner", at: Date.now() }; } });
  assert.equal((await loser.acquire()).ok, false);
  const c = installation(gh, { login: "gm-c" }); const stop = new AbortController(); c.sync.pause = async () => stop.abort();
  const cut = await c.sync.run({ signal: stop.signal }); assert.equal(cut.cancelled, true); assert.equal(cut.added.length, 1); assert.equal(c.packs.docs.size, 1);
  assert.equal((await c.sync.run()).added.length, 1);
});

test("offline: the sync reports it and changes nothing; signed out likewise; an uninitialised library is not an error", async () => {
  const gh = seeded(); const b = installation(gh, { login: "gm-b" });
  const empty = await b.sync.run(); assert.equal(empty.ok, true); assert.equal(empty.added.length, 0);
  const real = gh.fetch; gh.fetch = async () => { throw new TypeError("Failed to fetch"); };
  const off = await b.sync.run(); assert.equal(off.ok, false); assert.equal(off.stoppedCode, "github.offline"); assert.match(off.recovery, /offline/); assert.equal(b.lock.read(), null);
  gh.fetch = real; gh.failNext.push(response(401, { message: "Bad credentials" }));
  const out = await b.sync.run(); assert.equal(out.stoppedCode, "auth.revoked");
  assert.ok(isOfflineError({ code: "github.offline" }) && !isOfflineError({ code: "publish.conflict" }));
});

test("the queue holds requests, not content, and a queued update is re-checked against the library before upload", async () => {
  const store = { v: [] }; const q = new PublishQueue({ read: () => store.v, write: async (v) => { store.v = v; } });
  await q.add({ uuid: "Actor.worldActorAAAAAA", mode: "update", id: "x", baseRevision: 1, pack: "npcs", meta: {}, options: {}, name: "Veyra" });
  await q.add({ uuid: "Actor.worldActorAAAAAA", mode: "update", id: "x", baseRevision: 1, pack: "npcs", meta: { notes: "second thoughts" }, options: {}, name: "Veyra" });
  assert.equal(q.list().length, 1, "queued twice is queued once"); assert.equal(q.list()[0].meta.notes, "second thoughts");
  assert.ok(!JSON.stringify(store.v).includes("system"), "no document content is stored in the queue");
  // While this GM was offline the entry moved on: the queued update is refused, not forced.
  const gh = seeded(); const a = installation(gh, { files: ART }); const source = customNpc();
  const { published: [p] } = await a.publisher.publish([req(source)]);
  source.system.resources.hp.max = 40; await a.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 1 })]);
  source.system.resources.hp.max = 41;
  const queued = { ...q.list()[0], id: p.id };
  await a.publisher.publish([req(source, { mode: queued.mode, id: queued.id, baseRevision: queued.baseRevision })]).then(() => assert.fail("should conflict"), async (e) => { assert.equal(e.code, "publish.conflict"); await q.fail(queued.uuid, e, { needsReview: true }); });
  assert.equal(q.list()[0].needsReview, true); assert.equal(q.list()[0].attempts, 1); assert.equal(JSON.parse(gh.files()[p.path]).document.system.resources.hp.max, 40);
  await q.remove(queued.uuid); assert.equal(q.list().length, 0);
});

test("the notification reads as the brief's example", () => {
  const n = (pack, k) => Array.from({ length: k }, () => ({ pack }));
  assert.equal(describeChanges({ added: [...n("bestiary", 3), ...n("magical-items", 5)], updated: n("spells", 2), unresolved: 1 }), "3 new creatures, 5 new magical items, 2 updated spells and 1 unresolved dependency.");
  assert.equal(describeChanges({}), "");
  const plan = planSync([{ path: "actors/creatures/AAAAAAAAAAAAAAAA.json", sha: "1" }, { path: "notes.txt", sha: "2" }, { path: "index.json", sha: "3" }], new Map([["AAAAAAAAAAAAAAAA", { pack: "bestiary", blobSha: "1" }]]));
  assert.equal(plan.unchanged, 1); assert.equal(plan.changes, 0);
});

test("performance: 1,000 synthetic entries — first sync, incremental sync, requests", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b" });
  const base = sanitise(goblin(), { documentType: "Actor" }).document;
  const PER = process.env.TRGSL_FAST ? 5 : 100; const N = PER * 10;
  const t0 = performance.now();
  for (let batch = 0; batch < 10; batch += 1) {
    await a.publisher.publish(Array.from({ length: PER }, (_, i) => { const s = clone(base); s._id = `w${String(batch * PER + i).padStart(15, "0")}`; s.name = `Synthetic ${batch * PER + i}`; s.prototypeToken.name = s.name; return req(s, { pack: "bestiary" }); }));
  }
  const t1 = performance.now(); const first = await b.sync.run(); const t2 = performance.now(); const second = await b.sync.run(); const t3 = performance.now();
  const plan = planSync((await b.github.tree()).files, await b.packs.localIndex()); const t4 = performance.now();
  assert.equal(first.added.length, N); assert.equal(first.failed.length, 0); assert.equal(second.added.length + second.updated.length, 0); assert.equal(plan.unchanged, N);
  console.log(`# PERF (Node, simulated GitHub, no network): publish ${N} in 10 commits ${(t1 - t0).toFixed(0)} ms; first sync ${(t2 - t1).toFixed(0)} ms, ${first.requests} requests; incremental sync ${(t3 - t2).toFixed(0)} ms, ${second.requests} requests; plan ${(t4 - t3).toFixed(1)} ms; entry size ${(JSON.stringify(base).length / 1024).toFixed(1)} KB`);
  assert.ok(second.requests <= 2);
});
