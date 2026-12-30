import test from "node:test"; import assert from "node:assert/strict";
import { sanitise, summarise, PRIVATE_FIELDS } from "../module/serialise.mjs";
import { canonical, checksumOf, newSharedId, isSharedId, walk } from "../module/ids.mjs";
import { classifyImage, prepareAssets, localiseImages, collectImages, looksLikeImage, FALLBACKS, ASSET_TOKEN } from "../module/assets.mjs";
import { collectDependencies, classifyDependencies, sharedClosure, STATUS } from "../module/dependencies.mjs";
import { packsFor, validateEntry, parseEntryPath, parseAssetPath, entryPath } from "../module/schema.mjs";
import { sha256Hex } from "../module/ids.mjs";
import { goblin, png } from "./fakes.mjs";

const A = { documentType: "Actor" };
function injured() {
  const g = goblin();
  g.ownership = { default: 0, userAAAAAAAAAAAA: 3 }; g.folder = "FolderAAAAAAAAAA"; g.sort = 400;
  g.system.resources.hp.value = 7; g.system.resources.hp.temp = 5; g.system.resources.ap.value = 0; g.system.resources.reactions.value = 0;
  g.system.gm.notes = "Secretly works for Mara."; g.system.gm.treasure = "Key to the vault"; g.system.details.notes = "Session 4: fled.";
  g.flags = { "trg-prime": { keep: 1 }, "some-other-module": { x: 1 }, "trg-shared-library": { link: { id: "x" } }, core: { sheetLock: true } };
  g._stats.lastModifiedBy = "userAAAAAAAAAAAA";
  g.effects = [
    { _id: "effPermanent0001", name: "Thick Hide", changes: [{ key: "system.combat.armour.dr", value: "1", mode: 2 }], duration: { seconds: null, rounds: null, turns: null }, statuses: [], flags: {} },
    { _id: "effTemporary0001", name: "Frightened", changes: [], duration: { rounds: 3 }, statuses: ["frightened"], flags: {}, origin: "Scene.sceneAAAAAAAAAAA.Token.tokenAAAAAAAAAAA" }
  ];
  const sword = g.items.find((i) => i.name === "Shortsword"); sword.system.attackedThisTurn = true; sword.system.loaded = false;
  g.items.find((i) => i.type === "ability").system.usesValue = 2;
  return g;
}

test("shared IDs: 16 characters, fresh every time, never derived from a world ID", () => {
  const ids = new Set(Array.from({ length: 500 }, () => newSharedId()));
  assert.equal(ids.size, 500); for (const id of ids) assert.ok(isSharedId(id));
  assert.ok(!ids.has(goblin()._id));
});

test("checksum: independent of key order, sensitive to content", async () => {
  const a = { b: 1, a: [1, { y: 2, x: 1 }] }; const b = { a: [1, { x: 1, y: 2 }], b: 1 };
  assert.equal(canonical(a), canonical(b)); assert.equal(await checksumOf(a), await checksumOf(b));
  assert.notEqual(await checksumOf(a), await checksumOf({ ...a, b: 2 }));
});

test("serialise: an injured creature is published fully restored, with its maximums untouched", () => {
  const src = injured(); const { document, report } = sanitise(src, A);
  assert.equal(document.system.resources.hp.value, 30); assert.equal(document.system.resources.hp.max, 30); assert.equal(document.system.resources.hp.temp, 0);
  assert.equal(document.system.resources.ap.value, 3); assert.equal(document.system.resources.reactions.value, 1);
  assert.ok(report.reset.some((r) => r.what === "Hit points" && r.from === 7 && r.to === 30));
  const sword = document.items.find((i) => i.name === "Shortsword"); assert.equal(sword.system.attackedThisTurn, false); assert.equal(sword.system.loaded, false, "loaded is left as the author has it");
  assert.equal(document.items.find((i) => i.type === "ability").system.usesValue, 0);
  assert.equal(src.system.resources.hp.value, 7, "the author's own document is not changed");
});

test("serialise: a calculated maximum (stored as 0) is taken from the live actor, so a caster is not published with no power points", () => {
  const g = injured(); g.system.resources.pp = { value: 3, base: 12, max: 0, locked: 2 };
  const { document, report } = sanitise(g, { ...A, live: { maxima: { hp: 83, pp: 12, ap: 3, reactions: 1 }, hasPlayerOwner: false } });
  assert.equal(document.system.resources.pp.value, 12); assert.equal(document.system.resources.pp.locked, 0); assert.equal(document.system.resources.hp.value, 83);
  assert.equal(document.system.resources.pp.max, 0, "stored maximums are never rewritten"); assert.equal(document.system.resources.hp.max, 30);
  assert.equal(report.playerOwned, false, "the Gamesmaster who made it is not a player owner");
  assert.equal(sanitise(g, { ...A, live: { hasPlayerOwner: true } }).report.playerOwned, true);
  const noLive = sanitise(g, A).document; assert.equal(noLive.system.resources.pp.value, 0, "without live figures the stored maximum is all there is");
});

test("serialise: 'as it is now' keeps the current state when the author chooses it", () => {
  const { document, report } = sanitise(injured(), { ...A, state: "asIs" });
  assert.equal(document.system.resources.hp.value, 7); assert.equal(document.effects.length, 2); assert.equal(report.reset.length, 0);
});

test("serialise: temporary conditions go, permanent effects stay", () => {
  const { document, report } = sanitise(injured(), A);
  assert.deepEqual(document.effects.map((e) => e.name), ["Thick Hide"]); assert.deepEqual(report.removedEffects.map((e) => e.name), ["Frightened"]);
  assert.equal(document.effects[0].changes[0].key, "system.combat.armour.dr");
});

test("serialise: nothing of the world travels — ownership, user IDs, folders, world ID, scene references", () => {
  const { document, report } = sanitise(injured(), A);
  const text = JSON.stringify(document);
  for (const banned of ["userAAAAAAAAAAAA", "FolderAAAAAAAAAA", "sceneAAAAAAAAAAA", "tokenAAAAAAAAAAA", '"ownership"', '"folder"', '"lastModifiedBy"', "some-other-module", "sheetLock"]) assert.ok(!text.includes(banned), banned);
  assert.equal(document._id, undefined); assert.equal(report.originalId, "gfLrAf6ABYqfapmm"); assert.equal(report.playerOwned, false);
  assert.deepEqual(report.droppedFlags, ["some-other-module"]);
  assert.equal(document.flags["trg-shared-library"], undefined);
});

test("serialise: what mechanics need survives exactly — embedded IDs, system data, automation flags, compendium sources", () => {
  const src = goblin(); const { document } = sanitise(src, A);
  assert.deepEqual(document.items.map((i) => i._id), src.items.map((i) => i._id));
  for (const [i, item] of src.items.entries()) {
    assert.deepEqual(document.items[i].flags, item.flags, `${item.name} flags`);
    assert.equal(document.items[i]._stats.compendiumSource, item._stats.compendiumSource);
    assert.deepEqual(document.items[i].system, item.system, `${item.name} system data`);
  }
  const expected = JSON.parse(JSON.stringify(src.system)); expected.gm.notes = ""; expected.gm.role = ""; expected.details.notes = "";
  assert.deepEqual(document.system, expected, "only the three private text fields differ"); assert.deepEqual(document.prototypeToken.sight, src.prototypeToken.sight);
  assert.equal(document.items[0].flags["trg-prime"].creatureAbility.activation.kind, "reaction");
  assert.ok(document.items.some((i) => /^Compendium\.trg-prime\.ammunition\.Item\./.test(i._stats.compendiumSource)) && document.items.some((i) => /^Compendium\.trg-prime\.weapons\.[A-Za-z0-9]{16}$/.test(i._stats.compendiumSource)), "both UUID forms are kept as they are");
});

test("serialise: GM notes are left out unless the author includes them", () => {
  const off = sanitise(injured(), A); assert.equal(off.document.system.gm.notes, ""); assert.equal(off.document.system.gm.treasure, ""); assert.equal(off.document.system.details.notes, "");
  assert.deepEqual(off.report.privateFields.sort(), ["system.details.notes", "system.gm.notes", "system.gm.role", "system.gm.treasure"]);
  assert.equal(off.document.system.gm.dp, goblin().system.gm.dp, "Design Points are mechanics, not notes");
  const on = sanitise(injured(), { ...A, gmNotes: true }); assert.equal(on.document.system.gm.notes, "Secretly works for Mara."); assert.equal(on.report.privateKept.length, 4);
  assert.equal(PRIVATE_FIELDS.length, 5);
});

test("serialise: scripts are removed; world links are remapped to shared entries or reported", () => {
  const g = goblin();
  g.system.details.biography = `<p onclick="steal()">Carries @UUID[Item.itemWorldAAAAAAA]{the Blade} and knows @UUID[Actor.bossWorldAAAAAAA]{the Boss}; see @UUID[Actor.gfLrAf6ABYqfapmm]{itself} and @UUID[Compendium.trg-prime.spells.Item.spellAAAAAAAAAAA]{Bolt}.</p><script>fetch("//evil")</script>`;
  const { document, report } = sanitise(g, { ...A, sharedFor: (type, id) => (id === "itemWorldAAAAAAA" ? { pack: "magical-items", id: "SharedBlade00001" } : null), self: { pack: "bestiary", id: "SharedGoblin0001" } });
  const bio = document.system.details.biography;
  assert.ok(!/script|onclick|evil|steal/.test(bio)); assert.equal(report.scripts, 1);
  assert.ok(bio.includes("@UUID[Compendium.world.shared-magical-items.Item.SharedBlade00001]{the Blade}"));
  assert.ok(bio.includes("@UUID[Compendium.world.shared-bestiary.Actor.SharedGoblin0001]{itself}"));
  assert.ok(bio.includes("@UUID[Actor.bossWorldAAAAAAA]")); assert.deepEqual(report.worldLinks.map((w) => w.ref), ["Actor.bossWorldAAAAAAA"]);
  assert.ok(bio.includes("Compendium.trg-prime.spells.Item.spellAAAAAAAAAAA"), "official compendium UUIDs are preserved");
  assert.equal(report.compendiumLinks.filter((l) => l.pkg === "trg-prime").length, 1);
});

test("serialise: options can leave out embedded items and effects", () => {
  const none = sanitise(injured(), { ...A, embeddedItems: false, effects: false });
  assert.equal(none.document.items.length, 0); assert.equal(none.document.effects.length, 0); assert.equal(none.report.itemsRemoved, 14);
});

test("summary and category: a creature goes to the Bestiary first; item packs follow the system's real types", () => {
  const s = summarise(goblin(), "Actor"); assert.equal(s.items, 14); assert.ok(s.abilities >= 1); assert.equal(s.storedLevel, 1);
  assert.equal(packsFor("Actor", "npc", goblin())[0].key, "bestiary"); assert.equal(packsFor("Actor", "npc", { items: [] })[0].key, "npcs");
  assert.deepEqual(packsFor("Item", "feat").map((p) => p.key), ["feats", "archetypes"]);
  assert.deepEqual(packsFor("Item", "weapon").map((p) => p.key), ["weapons", "magical-items"]);
  assert.equal(packsFor("JournalEntry", undefined)[0].key, "journals");
  assert.deepEqual(parseEntryPath(entryPath("bestiary", "SharedGoblin0001")), { pack: "bestiary", id: "SharedGoblin0001" });
  assert.equal(parseEntryPath("actors/creatures/Goblin Warrior.json"), null, "a file named by a name is not an entry");
  assert.equal(parseAssetPath("assets/tokens/x.png"), null);
});

test("artwork: paths are classified — referenced, custom, external, unsupported", () => {
  assert.equal(classifyImage("icons/svg/daze.svg").kind, "foundry");
  assert.equal(classifyImage("systems/trg-prime/assets/weapons/short-sword.png").kind, "system");
  assert.deepEqual(classifyImage("modules/fiends-and-fables-prime/assets/creatures/Goblin%20Warrior.png"), { kind: "module", package: "fiends-and-fables-prime" });
  assert.equal(classifyImage("worlds/test/art/boss.webp").kind, "custom"); assert.equal(classifyImage("https://example.com/a.png").kind, "external");
  assert.equal(classifyImage("worlds/test/art/boss.svg").kind, "unsupported"); assert.equal(classifyImage("data:image/png;base64,AAAA").kind, "inline");
  assert.equal(classifyImage(`trg-shared-library/assets/${"a".repeat(64)}.png`).kind, "shared");
});

test("artwork: custom pictures are uploaded once under their checksum; sourcebook art is referenced; a missing file gets a placeholder", async () => {
  const g = goblin(); const portrait = png(1); const other = png(2);
  g.img = "worlds/test/art/goblin.png"; g.prototypeToken.texture.src = "worlds/test/art/goblin.png";
  g.items[0].img = "worlds/test/art/icon.png"; g.items[1].img = "worlds/test/art/missing.png"; g.items[2].img = "worlds/test/art/notes.png"; g.items[3].img = "worlds/test/vector.svg";
  const files = { "worlds/test/art/goblin.png": portrait, "worlds/test/art/icon.png": other, "worlds/test/art/notes.png": new TextEncoder().encode("not a picture") };
  const { document } = sanitise(g, A);
  const art = await prepareAssets(document, "Actor", { include: {}, read: async (p) => files[p] ?? null, hash: sha256Hex });
  assert.equal(art.uploads.length, 2, "portrait and token are the same file: one upload");
  const sha = await sha256Hex(portrait);
  assert.equal(document.img, `${ASSET_TOKEN}${sha}.png`); assert.equal(document.prototypeToken.texture.src, document.img);
  assert.ok(art.uploads.some((u) => u.path === `assets/portraits/${sha}.png`)); assert.notEqual(art.uploads[0].path, art.uploads[1].path);
  assert.deepEqual(art.issues.map((i) => i.code).sort(), ["broken", "notImage", "unsupported"]);
  assert.equal(document.items[1].img, FALLBACKS.icons); assert.equal(document.items[2].img, FALLBACKS.icons);
  assert.equal(document.items.find((i) => i.name === "Shortsword").img, "systems/trg-prime/assets/weapons/short-sword.png", "system art is referenced, never uploaded");
  // Already in the library: nothing is uploaded again.
  const again = sanitise(g, A).document;
  const second = await prepareAssets(again, "Actor", { include: {}, read: async (p) => files[p] ?? null, hash: sha256Hex, existing: new Map([[sha, `assets/portraits/${sha}.png`]]) });
  assert.equal(second.uploads.length, 1);
  // Not ticked for sharing: a placeholder, and nothing uploaded.
  const held = sanitise(g, A).document;
  const none = await prepareAssets(held, "Actor", { include: { portrait: false, token: false, icons: false }, read: async (p) => files[p] ?? null, hash: sha256Hex });
  assert.equal(none.uploads.length, 0); assert.equal(held.img, FALLBACKS.portraits);
  assert.ok(looksLikeImage(portrait, "png") && !looksLikeImage(portrait, "jpg"));
});

test("artwork: module art makes that module a requirement; on arrival tokens become local paths or placeholders", async () => {
  const { document } = sanitise(goblin(), A);
  const art = await prepareAssets(document, "Actor", { include: {}, read: async () => null, hash: sha256Hex });
  assert.deepEqual([...art.modules], ["fiends-and-fables-prime"]); assert.equal(art.uploads.length, 0);
  const sha = "b".repeat(64); const doc = { img: `${ASSET_TOKEN}${sha}.webp`, prototypeToken: { texture: { src: `${ASSET_TOKEN}${"c".repeat(64)}.png` } }, system: { text: `<img src="${ASSET_TOKEN}${sha}.webp">` } };
  const { missing } = localiseImages(doc, "Actor", new Set([sha]));
  assert.equal(doc.img, `trg-shared-library/assets/${sha}.webp`); assert.ok(doc.system.text.includes(`src="trg-shared-library/assets/${sha}.webp"`));
  assert.equal(doc.prototypeToken.texture.src, FALLBACKS.tokens); assert.deepEqual(missing, ["c".repeat(64)]);
  assert.equal(collectImages(doc, "Actor").length, 3);
});

test("dependencies: the brief's example — sourcebooks available, a custom spell requiring download, a token included, an absent ability missing", () => {
  const entry = {
    requires: [{ kind: "system", id: "trg-prime", version: "3.721.99" }, { kind: "module", id: "trg-echoes-of-steel", title: "Echoes of Steel", version: "0.22.2", optional: false, reasons: ["automation data"] }, { kind: "module", id: "trg-eldritch-arts", title: "Eldritch Arts", version: "0.19.0", optional: false, reasons: ["linked content"] }, { kind: "module", id: "trg-inner-tempest", title: "Inner Tempest", version: "1.1.3", optional: false, reasons: ["automation data"] }, { kind: "module", id: "trg-pillars-of-faith", title: "Pillars of Faith", version: "0.13.6", optional: true, reasons: ["content copied from its compendia"] }],
    dependencies: [{ kind: "shared", id: "CustomSpell00001", pack: "spells", optional: false }, { kind: "asset", sha256: "t".repeat(64), role: "tokens" }, { kind: "shared", id: "AbsentAbility001", pack: "abilities", optional: false }, { kind: "compendium", uuid: "Compendium.trg-prime.feats.Item.featAAAAAAAAAAAA", package: "trg-prime", pack: "feats", id: "featAAAAAAAAAAAA", optional: false, embedded: false }, { kind: "world", ref: "Actor.bossWorldAAAAAAA" }]
  };
  const ctx = { system: { id: "trg-prime", version: "3.721.99" }, modules: new Map([["trg-echoes-of-steel", { active: true, version: "0.22.2" }], ["trg-eldritch-arts", { active: true, version: "0.19.0" }], ["trg-inner-tempest", { active: false, version: "1.1.3" }]]), hasCompendium: () => true, localShared: new Set(), libraryShared: new Set(["CustomSpell00001"]), localAssets: new Set(), libraryAssets: new Set(), included: new Set(["t".repeat(64)]) };
  const c = classifyDependencies(entry, ctx); const by = (label) => c.rows.find((r) => r.label.includes(label));
  assert.equal(by("TRG Prime").status, STATUS.installed); assert.equal(by("Echoes of Steel").status, STATUS.installed); assert.equal(by("Eldritch Arts").status, STATUS.installed);
  assert.equal(by("Inner Tempest").status, STATUS.missing, "a sourcebook that is installed but disabled is reported"); assert.equal(by("Pillars of Faith").status, STATUS.optional);
  assert.equal(by("CustomSpell00001").status, STATUS.library); assert.match(by("CustomSpell00001").note, /Requires download/);
  assert.equal(by("Artwork").status, STATUS.library); assert.match(by("Artwork").note, /Included/);
  assert.equal(by("AbsentAbility001").status, STATUS.missing); assert.equal(by("Actor.bossWorld").status, STATUS.unresolved);
  assert.equal(c.missing, 2); assert.equal(c.unresolved, 1);
  const older = classifyDependencies(entry, { ...ctx, system: { id: "trg-prime", version: "3.700.0" } }); assert.equal(older.rows[0].status, STATUS.unresolved);
  const wrong = classifyDependencies({ requires: [{ kind: "system", id: "pf2e", version: "1" }], dependencies: [] }, ctx); assert.equal(wrong.rows[0].status, STATUS.incompatible);
});

test("dependencies: read from the document by UUID; circular and repeated links end", () => {
  const g = goblin(); g.system.details.biography = "@UUID[Compendium.trg-eldritch-arts.ea-spells.Item.spellAAAAAAAAAAA]{x} @UUID[Compendium.world.shared-spells.Item.CustomSpell00001]{y} @UUID[Compendium.world.shared-spells.Item.CustomSpell00001]{again}";
  const { document, report } = sanitise(g, A);
  const d = collectDependencies(document, { report, assets: [], artModules: new Set(["fiends-and-fables-prime"]), system: { id: "trg-prime", version: "3.721.99" }, modules: [] });
  assert.deepEqual(d.requires.map((r) => r.id), ["trg-prime", "fiends-and-fables-prime", "trg-eldritch-arts"]);
  assert.equal(d.requires[1].optional, false); assert.equal(d.dependencies.filter((x) => x.kind === "shared").length, 1, "a repeated link is one dependency");
  const embedded = d.dependencies.filter((x) => x.kind === "compendium" && x.embedded); assert.equal(embedded.length, 14); assert.ok(embedded.every((x) => x.optional && x.name));
  const links = { a: ["b"], b: ["c", "a"], c: ["a", "c"] };
  assert.deepEqual([...sharedClosure(["a"], (id) => links[id])].sort(), ["a", "b", "c"]);
});

test("validation: a damaged, renamed, private or too-new entry is refused before anything is written", async () => {
  const { document } = sanitise(goblin(), A);
  const base = async (over = {}) => { const e = { format: "trg-shared-entry", schemaVersion: 1, id: "SharedGoblin0001", documentType: "Actor", type: "npc", pack: "bestiary", name: document.name, author: { login: "gm-a" }, version: "1.0.0", revision: 1, revisions: [{}], system: { id: "trg-prime", version: "3.721.99" }, requires: [], dependencies: [], assets: [], document: JSON.parse(JSON.stringify(document)), ...over }; e.checksum = over.checksum ?? await checksumOf(e.document); return e; };
  await validateEntry(await base(), { path: "actors/creatures/SharedGoblin0001.json" });
  const refused = async (entry, code, path = "actors/creatures/SharedGoblin0001.json") => assert.rejects(validateEntry(entry, { path }), (e) => e.code === code, code);
  await refused(await base({ checksum: "0".repeat(64) }), "data.checksum");
  const edited = await base(); edited.document.system.resources.hp.max = 999; await refused(edited, "data.checksum");
  await refused(await base(), "data.path", "actors/npcs/SharedGoblin0001.json"); await refused(await base(), "data.path", "actors/creatures/OtherGoblin00001.json");
  await refused(await base({ schemaVersion: 2 }), "data.newer"); await refused(await base({ pack: "spells" }), "data.pack"); await refused(await base({ documentType: "Playlist" }), "data.type");
  const owned = await base(); owned.document.ownership = { default: 3 }; owned.checksum = await checksumOf(owned.document); await refused(owned, "data.private");
  await refused(await base({ system: { id: "dnd5e" } }), "data.system"); await refused({ hello: 1 }, "data.notEntry");
  let n = 0; walk(document, () => { n += 1; }); assert.ok(n > 500);
});

test("an item published from a sheet leaves its carrier's state behind; one from the Items list is as it was", () => {
  const source = { _id: "abcdefghijklmnop", name: "Wand", type: "gear", img: "icons/svg/item-bag.svg",
    system: { quantity: 3, equipped: true, invested: true, stowed: true, hp: { value: 2, max: 9 }, uses: 1 },
    flags: { "trg-prime": { chargedItem: { kind: "wand", maximumPP: 6, spells: [] }, grantedBy: { sourceName: "Feat" }, rechargeBlockedUntil: 50, inside: "bag" } },
    effects: [{ _id: "aaaaaaaaaaaaaaaa", name: "Glow", origin: "Actor.bbbbbbbbbbbbbbbb.Item.abcdefghijklmnop" }] };
  const out = sanitise(source, { documentType: "Item", live: { carried: true } });
  const s = out.document.system;
  assert.deepEqual([s.quantity, s.equipped, s.invested, s.stowed, s.hp.value, s.uses], [1, false, false, false, 9, 6]);
  assert.deepEqual(Object.keys(out.document.flags["trg-prime"]), ["chargedItem"]);
  assert.equal(out.document.effects[0].origin, null); assert.equal(out.report.worldLinks.length, 0);
  assert.ok(out.report.reset.some((r) => r.what === "Charge" && r.from === 1 && r.to === 6), "the preview can say so");
  assert.equal(source.system.quantity, 3, "the item on the sheet is not touched");
  const plain = sanitise(source, { documentType: "Item", live: {} }).document.system;
  assert.deepEqual([plain.quantity, plain.equipped, plain.uses], [3, true, 1]);
  const kit = sanitise({ name: "Kit", type: "consumable", system: { quantity: 2, uses: { value: 1, max: 10 } }, flags: {}, effects: [] }, { documentType: "Item", live: { carried: true } }).document.system;
  assert.deepEqual([kit.quantity, kit.uses], [1, { value: 10, max: 10 }]);
  const arrows = sanitise({ name: "Arrows", type: "ammunition", system: { quantity: 7, batchSize: 20 }, flags: {}, effects: [] }, { documentType: "Item", live: { carried: true } }).document.system;
  assert.equal(arrows.quantity, 20, "ammunition is shared by its batch");
});
