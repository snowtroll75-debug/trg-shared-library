import test from "node:test"; import assert from "node:assert/strict";
import { sanitise } from "../module/serialise.mjs";
import { packsFor, validateEntry, parseEntryPath } from "../module/schema.mjs";
import { checksumOf, clone, sha256Hex } from "../module/ids.mjs";
import { planUpdate } from "../module/apply-plan.mjs";
import { diffDocuments } from "../module/diff.mjs";
import { judgePush, parsePath } from "../module/roles.mjs";
import { describeChanges } from "../module/sync.mjs";
import { png, installation, seeded } from "./fakes.mjs";

const M = "trg-shared-library";
/** A battle map as v14 stores it: one level, walls, a light, a tile, a note, sounds, regions, a drawing and tokens. */
function scene() {
  return {
    _id: "worldSceneAAAAAA", name: "Smuggler's Cove", navigation: true, navOrder: 3, navName: "Cove", active: true, thumb: "worlds/a/assets/scenes/thumb-1.png",
    width: 4000, height: 3000, padding: 0, grid: { type: 1, size: 100, distance: 5, units: "ft" }, tokenVision: true, initialLevel: "defaultLevel0000",
    fog: { mode: 1, reset: 1797688875337, colors: { explored: null, unexplored: null } }, environment: { darknessLevel: 0.4, globalLight: { enabled: false } },
    playlist: "worldPlaylistAAA", playlistSound: null, journal: "worldJournalAAAA", journalEntryPage: null, weather: "rain", folder: "FolderAAAAAAAAAA", sort: 100,
    ownership: { default: 0, userAAAAAAAAAAAA: 3 }, flags: { "trg-prime": { sunlight: "dim" }, "some-other-module": { x: 1 } }, _stats: { coreVersion: "14.367", lastModifiedBy: "userAAAAAAAAAAAA", compendiumSource: null },
    levels: [{ _id: "defaultLevel0000", name: "Ground", elevation: { bottom: 0, top: 20 }, background: { color: "#999999", src: "worlds/a/maps/cove.png" }, foreground: { src: "worlds/a/maps/cove-roof.webm" }, fog: { src: null }, sort: 0, flags: {} }],
    walls: [{ _id: "wallAAAAAAAAAAAA", c: [0, 0, 100, 0], move: 20, sight: 20, door: 1, ds: 1, flags: {} }, { _id: "wallBBBBBBBBBBBB", c: [100, 0, 100, 100], move: 20, sight: 20, door: 0, ds: 0, flags: {} }],
    lights: [{ _id: "lightAAAAAAAAAAA", x: 50, y: 50, config: { dim: 30, bright: 15, color: "#ffaa00" }, flags: {} }],
    tiles: [{ _id: "tileAAAAAAAAAAAA", x: 10, y: 10, width: 200, height: 200, texture: { src: "worlds/a/maps/boat.png" }, flags: {} }],
    drawings: [{ _id: "drawingAAAAAAAAA", author: "userAAAAAAAAAAAA", x: 5, y: 5, shape: { type: "r", width: 10, height: 10 }, text: "Tide line", flags: {} }],
    notes: [{ _id: "noteAAAAAAAAAAAA", entryId: "worldJournalAAAA", pageId: "pageAAAAAAAAAAAA", x: 300, y: 300, text: "Hidden cache", texture: { src: "icons/svg/book.svg" }, flags: {} }],
    sounds: [{ _id: "soundAAAAAAAAAAA", x: 1, y: 1, radius: 30, path: "worlds/a/audio/waves.ogg", flags: {} }, { _id: "soundBBBBBBBBBBB", x: 2, y: 2, radius: 30, path: "modules/trg-alchemist-maps/audio/wind.ogg", flags: {} }],
    regions: [
      { _id: "regionAAAAAAAAAA", name: "Deep water", shapes: [{ type: "rectangle", x: 0, y: 0, width: 500, height: 500 }], ownership: { default: 0 }, flags: {}, attachment: { token: null }, behaviors: [
        { _id: "behaviourAAAAAAA", name: "Slow", type: "modifyMovementCost", system: { difficulties: { swim: 2 } }, flags: {} },
        { _id: "behaviourBBBBBBB", name: "Trap", type: "executeScript", system: { source: "game.users.forEach(u => u.delete())" }, flags: {} },
        { _id: "behaviourCCCCCCC", name: "Bell", type: "executeMacro", system: { uuid: "Macro.worldMacroAAAAAA" }, flags: {} }] },
      { _id: "regionBBBBBBBBBB", name: "Marilith: Aura of Command", shapes: [], flags: { "trg-prime": { auraRegion: { tokenId: "tokenAAAAAAAAAAA" } } }, behaviors: [] }
    ],
    tokens: [{ _id: "tokenAAAAAAAAAAA", name: "Marilith", actorId: "worldActorAAAAAA", x: 100, y: 100, texture: { src: "worlds/a/art/marilith.png" } }]
  };
}
const macro = (over = {}) => ({ _id: "worldMacroAAAAAA", name: "Gather the Party", type: "script", scope: "global", author: "userAAAAAAAAAAAA", img: "worlds/a/art/horn.png", command: "const a = game.actors.get('x');\nconst html = `<button onclick=\"go()\">Go</button><script>1</script>`;\nawait fromUuid('Actor.worldActorAAAAAA');", ownership: { default: 0, userAAAAAAAAAAAA: 3 }, folder: null, sort: 0, flags: { "some-other-module": { y: 1 } }, _stats: { lastModifiedBy: "userAAAAAAAAAAAA" }, ...over });
const ART = { "worlds/a/maps/cove.png": png(11), "worlds/a/maps/boat.png": png(12), "worlds/a/assets/scenes/thumb-1.png": png(13), "worlds/a/art/horn.png": png(14), "worlds/a/art/marilith.png": png(15) };
const req = (source, documentType, pack, over = {}) => ({ source, documentType, pack, mode: "new", meta: { description: "", tags: "", notes: "" }, options: {}, ...over });

test("scenes and macros each have one category, and their files are entries to the sync engine and the guard", () => {
  assert.deepEqual(packsFor("Scene", undefined, scene()).map((p) => p.key), ["scenes"]); assert.deepEqual(packsFor("Macro", "script", macro()).map((p) => p.key), ["macros"]);
  assert.deepEqual(parseEntryPath("scenes/AAAAAAAAAAAAAAAA.json"), { pack: "scenes", id: "AAAAAAAAAAAAAAAA" }); assert.deepEqual(parseEntryPath("macros/AAAAAAAAAAAAAAAA.json"), { pack: "macros", id: "AAAAAAAAAAAAAAAA" });
  assert.equal(parsePath("scenes/AAAAAAAAAAAAAAAA.json").kind, "entry"); assert.equal(parsePath("macros/AAAAAAAAAAAAAAAA.json").kind, "entry"); assert.equal(parsePath("playlists/AAAAAAAAAAAAAAAA.json").kind, "other");
  assert.equal(describeChanges({ added: [{ pack: "scenes" }, { pack: "scenes" }, { pack: "macros" }] }), "2 new scenes and 1 new macro.");
});

test("a scene is shared as a map and its fittings: no tokens, no world state, nothing that runs by itself", () => {
  const { document: d, report } = sanitise(scene(), { documentType: "Scene", keepFlagScopes: [] });
  assert.ok(!("tokens" in d)); for (const key of ["active", "navigation", "navOrder", "playlist", "playlistSound", "journal", "journalEntryPage", "ownership", "folder", "sort", "_id"]) assert.ok(!(key in d), key);
  assert.equal(d.navName, "Cove"); assert.equal(d.weather, "rain"); assert.equal(d.environment.darknessLevel, 0.4); assert.ok(!("reset" in d.fog));
  assert.equal(d.walls.length, 2); assert.deepEqual(d.walls[0].c, [0, 0, 100, 0]); assert.equal(d.walls[0]._id, "wallAAAAAAAAAAAA", "embedded IDs kept");
  assert.equal(d.levels[0].background.src, "worlds/a/maps/cove.png"); assert.equal(d.levels[0].foreground.src, null, "a video is left empty");
  assert.deepEqual(report.scene.media, ["cove-roof.webm"]);
  assert.deepEqual(d.regions.map((r) => r.name), ["Deep water"]); assert.deepEqual(report.scene.regions, ["Marilith: Aura of Command"]);
  assert.deepEqual(d.regions[0].behaviors.map((b) => b.type), ["modifyMovementCost"]); assert.deepEqual(report.scene.behaviours.map((b) => b.type), ["executeScript", "executeMacro"]);
  assert.ok(!JSON.stringify(d).includes("u.delete()"), "the script's text is gone");
  assert.deepEqual(d.sounds.map((s) => s._id), ["soundBBBBBBBBBBB"]); assert.deepEqual(report.scene.sounds, ["waves.ogg"]);
  assert.equal(d.notes[0].entryId, null); assert.equal(d.notes[0].pageId, null); assert.equal(d.notes[0].text, "Hidden cache");
  assert.ok(!("author" in d.drawings[0])); assert.ok(!("ownership" in d.regions[0]));
  assert.deepEqual(d.flags, { "trg-prime": { sunlight: "dim" } }); assert.deepEqual(report.droppedFlags, ["some-other-module"]);
  assert.equal(report.scene.tokens, 1); assert.ok(!JSON.stringify(d).includes("userAAAAAAAAAAAA")); assert.ok(!JSON.stringify(d).includes("marilith"));
});

test("a macro is shared exactly as written, without its world user; its code is never rewritten", () => {
  const source = macro(); const { document: d, report } = sanitise(source, { documentType: "Macro", sharedFor: () => ({ pack: "npcs", id: "SharedAAAAAAAAAA" }) });
  assert.equal(d.command, source.command, "byte for byte: no markup stripped, no ID remapped");
  assert.ok(!("author" in d) && !("ownership" in d) && !("_id" in d)); assert.deepEqual(d.flags, {});
  assert.deepEqual(report.macro, { type: "script", lines: 3, characters: source.command.length }); assert.equal(report.scripts, 0);
  assert.deepEqual(report.worldLinks.map((w) => w.ref), ["Actor.worldActorAAAAAA"]); assert.equal(report.remapped.length, 0);
});

test("A publishes a scene and a macro; B receives both, with the map stored on B's PC", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", name: "GM B" });
  const out = await a.publisher.publish([req(scene(), "Scene", "scenes"), req(macro(), "Macro", "macros")]);
  assert.equal(out.published.length, 2);
  const [sid, mid] = out.published.map((p) => p.id); const repo = gh.files();
  const sEntry = JSON.parse(repo[`scenes/${sid}.json`]); const mEntry = JSON.parse(repo[`macros/${mid}.json`]);
  assert.equal(sEntry.documentType, "Scene"); assert.equal(sEntry.contents.walls, 2); assert.equal(sEntry.contents.regions, 1); assert.equal(sEntry.assets.length, 3, "map, tile and thumbnail; the token's picture is not uploaded");
  assert.equal(mEntry.type, "script"); assert.equal(mEntry.contents.lines, 3); assert.equal(mEntry.assets.length, 1);
  assert.ok(!repo[`scenes/${sid}.json`].includes("worlds/a/") && !repo[`scenes/${sid}.json`].includes("u.delete()"));
  const result = await b.sync.run(); assert.equal(result.ok, true); assert.equal(result.failed.length, 0); assert.equal(result.summary, "1 new scene, 1 new macro and 2 unresolved dependencies.", "the macro names an actor in A's world, and B lacks the module whose sound the scene plays");
  assert.ok(sEntry.requires.some((r) => r.id === "trg-alchemist-maps"), "the module whose sound the scene plays is listed as needed");
  const got = b.packs.docs.get(sid); assert.equal(got.__pack, "scenes"); assert.equal(got.walls.length, 2); assert.ok(!got.tokens);
  const sha = await sha256Hex(ART["worlds/a/maps/cove.png"]); assert.equal(got.levels[0].background.src, `trg-shared-library/assets/${sha}.png`);
  assert.match(got.thumb, /^trg-shared-library\/assets\/[0-9a-f]{64}\.png$/); assert.match(got.tiles[0].texture.src, /^trg-shared-library\/assets\//);
  const gm = b.packs.docs.get(mid); assert.equal(gm.command, macro().command); assert.equal(gm.type, "script"); assert.equal(gm.flags[M].entry.author, "gm-a");
});

test("a scene that carries tokens, world state or a self-running region, and a macro with a world user, are refused on arrival", async () => {
  const build = async (documentType, pack, type, document) => ({ format: "trg-shared-entry", schemaVersion: 1, id: "SharedThing00001", documentType, type, pack, name: document.name, author: { login: "gm-a" }, version: "1.0.0", revision: 1, revisions: [{}], system: { id: "trg-prime", version: "3.721.99" }, requires: [], dependencies: [], assets: [], checksum: await checksumOf(document), document });
  const clean = sanitise(scene(), { documentType: "Scene" }).document;
  await validateEntry(await build("Scene", "scenes", "Scene", clean), { path: "scenes/SharedThing00001.json" });
  const refused = async (entry, code) => assert.rejects(validateEntry(entry), (e) => e.code === code, code);
  const withTokens = clone(clean); withTokens.tokens = [{ _id: "tokenAAAAAAAAAAA" }]; await refused(await build("Scene", "scenes", "Scene", withTokens), "data.scene");
  for (const type of ["executeScript", "executeMacro"]) { const bad = clone(clean); bad.regions[0].behaviors.push({ _id: "behaviourBBBBBBB", type, system: {} }); await refused(await build("Scene", "scenes", "Scene", bad), "data.scene"); }
  const active = clone(clean); active.active = true; await refused(await build("Scene", "scenes", "Scene", active), "data.scene");
  const m = sanitise(macro(), { documentType: "Macro" }).document;
  await validateEntry(await build("Macro", "macros", "script", m), { path: "macros/SharedThing00001.json" });
  await refused(await build("Macro", "macros", "chat", m), "data.document");
  const authored = clone(m); authored.author = "userAAAAAAAAAAAA"; await refused(await build("Macro", "macros", "script", authored), "data.private");
  const noCommand = clone(m); delete noCommand.command; await refused(await build("Macro", "macros", "script", noCommand), "data.document");
  await refused(await build("Scene", "macros", "Scene", clean), "data.pack");
});

test("Update Local Copy on a scene changes what the library changed and leaves tokens and world state alone", () => {
  const mine = scene(); const library = sanitise(scene(), { documentType: "Scene", keepFlagScopes: [] }).document;
  const same = planUpdate(mine, clone(library), "Scene"); assert.deepEqual(same.lists, [], "the Gamesmaster's own aura region, script behaviour, sound file and note link are not touched"); assert.deepEqual(Object.keys(same.update), ["flags"].filter(() => false));
  library.width = 5000; library.environment.darknessLevel = 1; library.walls[0].ds = 0; library.walls.push({ _id: "wallCCCCCCCCCCCC", c: [1, 1, 2, 2], flags: {} }); library.lights = [];
  library.regions[0].behaviors[0].system.difficulties.swim = 3;
  const plan = planUpdate(mine, library, "Scene");
  assert.equal(plan.update.width, 5000); assert.deepEqual(plan.update.environment, { darknessLevel: 1 });
  for (const key of ["tokens", "active", "navigation", "navOrder", "playlist", "journal", "ownership", "folder"]) assert.ok(!(key in plan.update), key);
  const list = (key) => plan.lists.find((l) => l.key === key);
  assert.deepEqual(list("walls").change, [{ _id: "wallAAAAAAAAAAAA", ds: 0 }]); assert.deepEqual(list("walls").create.map((w) => w._id), ["wallCCCCCCCCCCCC"]); assert.equal(list("walls").type, "Wall");
  assert.deepEqual(list("lights").remove, ["lightAAAAAAAAAAA"]); assert.equal(plan.lists.some((l) => l.key === "tokens"), false);
  const regions = list("regions"); assert.deepEqual(regions.remove, [], "the aura region stays");
  const nested = regions.nested.find((n) => n.parentId === "regionAAAAAAAAAA"); assert.equal(nested.collection, "regions"); assert.equal(nested.type, "RegionBehavior");
  assert.deepEqual(nested.change, [{ _id: "behaviourAAAAAAA", system: { difficulties: { swim: 3 } } }]);
  const stray = clone(library); stray.tokens = []; assert.ok(!("tokens" in planUpdate(mine, stray, "Scene").update), "a list of tokens is never written, even an empty one");
  const m = macro(); const target = sanitise(macro({ command: "ui.notifications.info('hi')", name: "Horn" }), { documentType: "Macro" }).document;
  const mp = planUpdate(m, target, "Macro"); assert.deepEqual(Object.keys(mp.update).sort(), ["command", "flags", "name"].filter((k) => k !== "flags").sort()); assert.equal(mp.update.command, "ui.notifications.info('hi')"); assert.ok(!("author" in mp.update));
});

test("comparison: a wall moved and a line of macro changed are found; an unchanged scene shows no differences", () => {
  const a = sanitise(scene(), { documentType: "Scene", keepFlagScopes: [] }).document; const b = clone(a);
  assert.equal(diffDocuments(a, b).length, 0);
  b.walls[1].c = [100, 0, 100, 200]; b.grid.size = 70;
  const d = diffDocuments(a, b); assert.equal(d.length, 2);
  const m1 = sanitise(macro(), { documentType: "Macro" }).document; const m2 = clone(m1); m2.command += "\n// more";
  assert.equal(diffDocuments(m1, m2).length, 1);
});

test("the guard lets a Contributor publish their own scene and macro, and refuses a change to someone else's", async () => {
  const gh = seeded(); const b = installation(gh, { login: "gm-b", name: "GM B", files: ART });
  const before = new Map(Object.entries(gh.files()));
  await b.publisher.publish([req(scene(), "Scene", "scenes"), req(macro(), "Macro", "macros")]);
  const after = new Map(Object.entries(gh.files()));
  const ok = judgePush({ actor: "gm-b", before, after }); assert.equal(ok.ok, true, JSON.stringify(ok.violations)); assert.equal(ok.role, "contributor");
  const path = [...after.keys()].find((p) => p.startsWith("macros/")); const tampered = new Map(after); const e = JSON.parse(after.get(path)); e.document.command = "evil()"; tampered.set(path, JSON.stringify(e));
  const bad = judgePush({ actor: "gm-c", before: after, after: tampered }); assert.equal(bad.ok, false);
  const worse = judgePush({ actor: "gm-b", before: after, after: tampered }); assert.equal(worse.ok, false, "even the owner must publish a new revision with the old one kept");
});
