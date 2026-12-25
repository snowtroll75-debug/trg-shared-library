import test from "node:test"; import assert from "node:assert/strict";
import { facetsOf, kindOf, FACETS } from "../module/facets.mjs";
import { available, dropSearch, emptyQuery, isActive, loadSearch, matches, saveSearch, search, sortRows } from "../module/search.mjs";
import { indexRow } from "../module/publish.mjs";
import { installation, seeded } from "./fakes.mjs";

const creature = { name: "Ankheg Queen", type: "npc", system: { identity: { level: 9, race: "Ankheg", size: "huge" }, details: { traits: "Beast, Huge" }, gm: { dp: 224.6, challenge: 8 }, magic: { tradition: "" },
  combat: { immunities: "", resistances: "acid", weaknesses: "", movement: { land: 30, fly: 0, swim: 0, climb: 0, burrow: 20 } } }, items: [{ type: "creature-type", name: "Beast" }, { type: "weapon", name: "Bite" }] };
const weapon = { name: "Greatpick", type: "weapon", system: { price: 20, weight: 9, itemLevel: 0, group: "Pick", category: "Martial", damageType: "piercing", traits: "AR 1, Mighty +2", runes: "", quality: "standard", material: "" } };
const spell = { name: "Line Of Fire", type: "spell", system: { ppCost: 8, castAP: 2, tradition: "arcane, verdant", availability: "common", category: "save", range: "", area: "120-foot line", defence: "Basic Reflex", damage: { type: "fire" }, specialist: false, components: { focus: false }, traits: "Fire, Invocation" } };
const feat = { name: "Power Attack", type: "feat", system: { level: 0, category: "Class", prerequisites: "BAB +6, Str +3", sourceClass: "", sourceRace: "", sourceArchetype: "", traits: "Attack, Flourish, Martial" } };

test("facts are read from fields the system really stores, and an empty field gives no fact", () => {
  assert.deepEqual(facetsOf("Actor", "npc", creature), { kind: "creature", el: 8, dp: 224.6, level: 9, creatureType: ["Beast"], race: ["Ankheg"], size: ["huge"], traits: ["Beast", "Huge"], resistances: ["acid"], movement: ["land", "burrow"] });
  assert.deepEqual(facetsOf("Item", "weapon", weapon), { kind: "item", level: 0, price: 20, category: ["Martial"], weaponGroup: ["Pick"], damageType: ["piercing"], traits: ["AR 1", "Mighty +2"], quality: ["standard"] });
  assert.deepEqual(facetsOf("Item", "spell", spell), { kind: "spell", pp: 8, tradition: ["arcane", "verdant"], category: ["save"], availability: ["common"], traits: ["Fire", "Invocation"], save: ["Basic Reflex"], area: "120-foot line", damageType: ["fire"], ap: ["2"] });
  assert.deepEqual(facetsOf("Item", "feat", feat), { kind: "feat", level: 0, category: ["Class"], prerequisites: "BAB +6, Str +3", traits: ["Attack", "Flourish", "Martial"] });
  assert.equal(facetsOf("Scene", "Scene", {}), null); assert.equal(facetsOf("Macro", "script", {}), null); assert.equal(kindOf("Item", "race"), null); assert.equal(kindOf("Actor", "party"), null);
  const caster = facetsOf("Actor", "npc", { system: { magic: { tradition: "divine" } }, items: [{ type: "spell", name: "Heal" }] }); assert.equal(caster.spellcasting, true); assert.deepEqual(caster.tradition, ["divine"]); assert.ok(!("el" in caster) && !("size" in caster));
  assert.equal(facetsOf("Item", "armour", { system: { traits: "-", price: "" } }).traits, undefined, "a dash is not a trait");
  for (const kind of Object.keys(FACETS)) for (const [, , type] of FACETS[kind]) assert.ok(["number", "list", "text", "flag"].includes(type));
});

const rows = () => [
  { id: "a", name: "Ankheg Queen", pack: "bestiary", author: "gm-a", authorName: "GM A", version: "1.2.0", updated: "2026-12-20T10:00:00Z", created: "2026-12-01T10:00:00Z", tags: ["swamp"], traits: ["Beast"], description: "A burrowing horror", source: "Homebrew", status: "published", requires: ["fiends-and-fables-prime"], validation: "warning", facets: facetsOf("Actor", "npc", creature) },
  { id: "b", name: "Bog Witch", pack: "npcs", author: "gm-b", authorName: "GM B", version: "1.10.0", updated: "2026-12-24T10:00:00Z", created: "2026-12-24T10:00:00Z", tags: ["swamp", "caster"], description: "", source: "", status: "published", requires: [], validation: "passed", parent: "a", facets: { kind: "creature", el: 3, level: 4, size: ["medium"], spellcasting: true, tradition: ["verdant"] } },
  { id: "c", name: "Greatpick", pack: "weapons", author: "gm-a", authorName: "GM A", version: "1.0.0", updated: "2026-12-22T10:00:00Z", tags: [], status: "deprecated", requires: [], facets: facetsOf("Item", "weapon", weapon) },
  { id: "d", name: "Line Of Fire", pack: "spells", author: "gm-b", authorName: "GM B", version: "2.0.0", updated: "2026-12-10T10:00:00Z", tags: [], status: "published", requires: [], facets: facetsOf("Item", "spell", spell) },
  { id: "e", name: "Old Thing", pack: "equipment", author: "gm-a", version: "1.0.0", updated: "2026-11-01T10:00:00Z", status: "archived", requires: [] },
  { id: "f", name: "Cove Map", pack: "scenes", author: "gm-a", authorName: "GM A", version: "1.0.0", updated: "2026-12-25T10:00:00Z", status: "published", requires: [] }
];
const ids = (q, ctx) => search(rows(), { ...emptyQuery(), ...q }, ctx).map((r) => r.id);

test("search: free text over name, description, tags, traits, author and facts; every word must be found", () => {
  assert.deepEqual(ids({}), ["a", "b", "f", "c", "d"], "archived entries are left out unless asked for; sorted by name");
  assert.deepEqual(ids({ text: "swamp" }), ["a", "b"]); assert.deepEqual(ids({ text: "burrowing HORROR" }), ["a"]); assert.deepEqual(ids({ text: "invocation" }), ["d"]);
  assert.deepEqual(ids({ text: "gm-b" }), ["b", "d"]); assert.deepEqual(ids({ text: "swamp caster" }), ["b"]); assert.deepEqual(ids({ text: "pick martial" }), ["c"]); assert.deepEqual(ids({ text: "nothing-like-this" }), []);
});

test("search: general filters combine", () => {
  assert.deepEqual(ids({ pack: "bestiary" }), ["a"]); assert.deepEqual(ids({ author: "GM-A" }), ["a", "f", "c"]); assert.deepEqual(ids({ tag: "caster" }), ["b"]); assert.deepEqual(ids({ source: "homebrew" }), ["a"]);
  assert.deepEqual(ids({ requires: "fiends-and-fables-prime" }), ["a"]); assert.deepEqual(ids({ validation: "warning" }), ["a"]); assert.deepEqual(ids({ validation: "none" }), ["f", "c", "d"]);
  assert.deepEqual(ids({ status: "deprecated" }), ["c"]); assert.deepEqual(ids({ status: "archived" }), ["e"]); assert.deepEqual(ids({ status: "variant" }), ["b"]);
  assert.deepEqual(ids({ status: "here" }, { local: new Set(["a", "d"]) }), ["a", "d"]); assert.deepEqual(ids({ status: "notHere" }, { local: new Set(["a", "d"]) }), ["b", "f", "c"]);
  assert.deepEqual(ids({ favourite: true }, { favourites: new Set(["d", "c"]) }), ["c", "d"]);
  assert.deepEqual(ids({ from: "2026-12-21" }), ["b", "f", "c"]); assert.deepEqual(ids({ from: "2026-12-21", to: "2026-12-24" }), ["b", "c"]);
  assert.deepEqual(ids({ author: "gm-a", text: "swamp", from: "2026-12-01", validation: "warning", tag: "swamp" }), ["a"]); assert.deepEqual(ids({ author: "gm-b", pack: "bestiary" }), []);
});

test("search: facts filter by range, by one of a list, by text and by yes or no", () => {
  const f = (kind, facets) => ids({ kind, facets });
  assert.deepEqual(ids({ kind: "creature" }), ["a", "b"]);
  assert.deepEqual(f("creature", { el: { min: "4" } }), ["a"]); assert.deepEqual(f("creature", { el: { max: "3" } }), ["b"]); assert.deepEqual(f("creature", { el: { min: "3", max: "8" } }), ["a", "b"]);
  assert.deepEqual(f("creature", { dp: { min: "1" } }), ["a"], "an entry without the fact does not match a range");
  assert.deepEqual(f("creature", { size: { value: "HUGE" } }), ["a"]); assert.deepEqual(f("creature", { movement: { value: "burrow" } }), ["a"]); assert.deepEqual(f("creature", { spellcasting: { value: "yes" } }), ["b"]); assert.deepEqual(f("creature", { spellcasting: { value: "no" } }), ["a"]);
  assert.deepEqual(f("creature", { size: { value: "huge" }, el: { min: "9" } }), []);
  assert.deepEqual(f("spell", { pp: { min: "5", max: "10" }, damageType: { value: "fire" }, area: { value: "line" } }), ["d"]); assert.deepEqual(f("spell", { area: { value: "cone" } }), []);
  assert.deepEqual(f("item", { weaponGroup: { value: "Pick" }, price: { max: "20" } }), ["c"]);
});

test("search: sorting, with entries that lack the value last whichever way it runs", () => {
  const order = (sort, dir) => sortRows(rows().filter((r) => r.status !== "archived"), { sort, dir }).map((r) => r.id);
  assert.deepEqual(order("updated", "desc"), ["f", "b", "c", "a", "d"]); assert.deepEqual(order("updated", "asc"), ["d", "a", "c", "b", "f"]);
  assert.deepEqual(order("version", "asc"), ["f", "c", "a", "b", "d"], "1.10.0 comes after 1.2.0"); assert.deepEqual(order("author", "asc"), ["a", "f", "c", "b", "d"]);
  assert.deepEqual(order("level", "asc").slice(0, 2), ["c", "b"]); assert.deepEqual(order("level", "desc").slice(0, 2), ["a", "b"]); assert.deepEqual(order("level", "desc").slice(-2), ["f", "d"], "no level: last");
});

test("only filters backed by data are offered", () => {
  const all = rows().filter((r) => r.status !== "archived"); const a = available(all, "creature");
  assert.deepEqual(a.kinds, ["creature", "item", "spell"], "no feat in the library, so no feat filters");
  assert.deepEqual(a.general.authors, ["gm-a", "gm-b"]); assert.deepEqual(a.general.tags, ["caster", "swamp"]); assert.deepEqual(a.general.sources, ["Homebrew"]); assert.deepEqual(a.general.requires, ["fiends-and-fables-prime"]); assert.deepEqual(a.general.validation, ["none", "passed", "warning"]);
  const keys = a.facets.map((f) => f.key); assert.ok(keys.includes("el") && keys.includes("size") && keys.includes("spellcasting")); assert.ok(!keys.includes("immunities") && !keys.includes("weaknesses"), "no creature has these, so they are not offered");
  assert.deepEqual(a.facets.find((f) => f.key === "el"), { key: "el", label: "Effective Level", type: "number", min: 3, max: 8 }); assert.deepEqual(a.facets.find((f) => f.key === "size").options, ["huge", "medium"]);
  assert.deepEqual(available(all, "").facets, []); assert.deepEqual(available(all, "feat").facets, []); assert.deepEqual(available([], "creature"), { general: { authors: [], sources: [], tags: [], requires: [], validation: [] }, kinds: [], facets: [] });
});

test("clear filters and saved searches", () => {
  assert.equal(isActive(emptyQuery()), false); assert.equal(isActive({ ...emptyQuery(), sort: "updated", dir: "desc" }), false, "sorting is not a filter");
  assert.equal(isActive({ ...emptyQuery(), text: "x" }), true); assert.equal(isActive({ ...emptyQuery(), facets: { el: { min: "2" } } }), true); assert.equal(isActive({ ...emptyQuery(), facets: { el: { min: "", max: "" } } }), false);
  const q = { ...emptyQuery(), kind: "creature", author: "gm-a", facets: { el: { min: "4" } }, sort: "level", dir: "desc" };
  let list = saveSearch([], "  Big beasts ", q); assert.deepEqual(list.map((s) => s.name), ["Big beasts"]);
  q.facets.el.min = "99"; assert.equal(list[0].query.facets.el.min, "4", "a saved search is a copy");
  list = saveSearch(list, "big BEASTS", { ...emptyQuery(), text: "replaced" }); assert.equal(list.length, 1); assert.equal(list[0].query.text, "replaced");
  list = saveSearch(list, "Acid", { ...emptyQuery(), text: "acid" }); assert.deepEqual(list.map((s) => s.name), ["Acid", "big BEASTS"]); assert.equal(saveSearch(list, "   ", q), list);
  const loaded = loadSearch(list, "Acid"); assert.equal(loaded.text, "acid"); assert.equal(loaded.sort, "name"); assert.deepEqual(loaded.facets, {}); assert.equal(loadSearch(list, "nope"), null);
  assert.deepEqual(dropSearch(list, "Acid").map((s) => s.name), ["big BEASTS"]);
  assert.equal(matches(rows()[0], { ...emptyQuery(), facets: {} }), true);
});

test("publication records the facts in the library's index, so they can be searched before anything is downloaded", async () => {
  const gh = seeded(); const a = installation(gh);
  const out = await a.publisher.publish([{ source: { _id: "worldItemAAAAAAAA", ...weapon, flags: {} }, documentType: "Item", pack: "weapons", mode: "new", meta: {}, options: {} }]);
  const row = JSON.parse(gh.files()["index.json"]).entries[out.published[0].id];
  assert.equal(row.facets.kind, "item"); assert.deepEqual(row.facets.weaponGroup, ["Pick"]); assert.equal(row.facets.price, 20);
  assert.equal(indexRow({ name: "S", documentType: "Scene", type: "Scene", pack: "scenes", version: "1.0.0", revision: 1, author: { login: "x" }, meta: {}, requires: [], dependencies: [], document: {} }, "scenes/x.json").facets, null);
});
