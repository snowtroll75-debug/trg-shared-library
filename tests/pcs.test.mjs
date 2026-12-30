import test from "node:test"; import assert from "node:assert/strict";
import { packsFor, parseEntryPath, newManifest } from "../module/schema.mjs";
import { describeChanges } from "../module/sync.mjs";
import { INDEX_PATH } from "../module/publish.mjs";
import { goblin, installation, seeded } from "./fakes.mjs";

const hero = () => { const g = goblin(); g._id = "heroAAAAAAAAAAAA"; g.name = "Hero"; g.type = "character"; g.items = g.items.filter((i) => i.type !== "creature-type"); return g; };
const req = (source, over = {}) => ({ source, documentType: "Actor", pack: "pcs", mode: "new", meta: { notes: "" }, options: {}, ...over });

test("a character goes to Shared PCs first, with NPCs still on offer; nothing else is offered PCs", () => {
  assert.deepEqual(packsFor("Actor", "character", hero()).map((p) => p.key), ["pcs", "npcs"]);
  for (const type of ["npc", "companion", "familiar"]) { const keys = packsFor("Actor", type, { items: [] }).map((p) => p.key); assert.equal(keys[0], "npcs"); assert.ok(!keys.includes("pcs"), type); }
  assert.deepEqual(parseEntryPath("actors/pcs/AAAAAAAAAAAAAAAA.json"), { pack: "pcs", id: "AAAAAAAAAAAAAAAA" });
  assert.ok(newManifest({ by: "x", date: "y" }).layout.actors.includes("pcs"));
  assert.equal(describeChanges({ added: [{ pack: "pcs" }], updated: [{ pack: "pcs" }, { pack: "pcs" }] }), "1 new player character and 2 updated player characters.");
});

test("a character published to PCs arrives in the other installation's Shared PCs", async () => {
  const gh = seeded(); const a = installation(gh); const b = installation(gh, { login: "gm-b", name: "GM B" });
  const id = (await a.publisher.publish([req(hero())])).published[0].id;
  assert.ok(gh.files()[`actors/pcs/${id}.json`]);
  const r = await b.sync.run(); assert.equal(r.failed.length, 0); assert.equal(b.packs.docs.get(id).__pack, "pcs");
  await assert.rejects(a.publisher.publish([req({ ...goblin(), _id: "npcAAAAAAAAAAAAA" })]), (e) => e.code === "publish.pack", "an NPC is refused");
});

test("a character filed under NPCs before 0.11.0 still arrives, and moves to PCs with only its category changed", async () => {
  const gh = seeded(); const a = installation(gh); const b = installation(gh, { login: "gm-b", name: "GM B" });
  const id = (await a.publisher.publish([req(hero(), { pack: "npcs" })])).published[0].id;
  await b.sync.run(); assert.equal(b.packs.docs.get(id).__pack, "npcs");
  const up = await a.publisher.publish([req(hero(), { mode: "update", id, baseRevision: 1 })]);
  assert.equal(up.published.length, 1, "the category alone is a change");
  assert.ok(!gh.files()[`actors/npcs/${id}.json`] && gh.files()[`actors/pcs/${id}.json`]);
  assert.equal(JSON.parse(gh.files()[INDEX_PATH]).entries[id].pack, "pcs");
  await b.sync.run(); assert.equal(b.packs.docs.get(id).__pack, "pcs"); assert.equal(b.packs.docs.size, 1, "no second copy left behind");
});
