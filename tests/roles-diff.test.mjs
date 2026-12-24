import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { roleOf, can, judgePush, administratorsOf, PATHS, parsePath } from "../module/roles.mjs";
import { flatten, diffDocuments, threeWay, applyChoices, summariseChanges, describeSummary, defaultChoice } from "../module/diff.mjs";
import { goblin } from "./fakes.mjs";

const manifest = JSON.stringify({ schemaVersion: 1, system: "trg-prime", created: { by: "Admin-GM" } });
const person = (role, active = true) => JSON.stringify({ login: "x", role, active });
const entry = (id, owner, revision = 1, extra = {}) => JSON.stringify({ id, name: "E", author: { login: extra.author ?? owner }, owner, revision, checksum: `c${revision}${extra.sum ?? ""}`, origin: { documentId: "w" }, ...extra.fields });
const A = "AAAAAAAAAAAAAAAA"; const B = "BBBBBBBBBBBBBBBB"; const P = "PPPPPPPPPPPPPPPP";
const base = () => new Map([["manifest.json", manifest], ["contributors/ed.json", person("editor")], ["contributors/carol.json", person("contributor")], ["contributors/dave.json", person("contributor")], ["contributors/gone.json", person("editor", false)], [`actors/npcs/${A}.json`, entry(A, "carol")], ["index.json", "{}"], [`assets/tokens/${"a".repeat(64)}.png`, "PNG"]]);
const push = (actor, change) => { const before = base(); const after = new Map(before); change(after, before); return judgePush({ actor, before, after }); };
const reasons = (r) => r.violations.map((v) => v.reason).join(" | ");

test("roles: who is what — the initialiser is the administrator, a stranger is a Viewer, a deactivated record counts for nothing", () => {
  const c = new Map([["ed", { role: "editor" }], ["gone", { role: "editor", active: false }], ["odd", { role: "wizard" }]]); const m = JSON.parse(manifest);
  assert.equal(roleOf("admin-gm", c, m), "administrator"); assert.equal(roleOf("ADMIN-GM", c, m), "administrator"); assert.equal(roleOf("Ed", c, m), "editor");
  assert.equal(roleOf("nobody", c, m), "viewer"); assert.equal(roleOf("gone", c, m), "viewer"); assert.equal(roleOf("odd", c, m), "viewer"); assert.equal(roleOf("", c, m), "viewer");
  assert.deepEqual(administratorsOf({ administrators: ["One", "two"], created: { by: "x" } }), ["one", "two"]);
});

test("roles: the permission table of the brief", () => {
  const t = (role, action, owner = false) => can(role, action, { owner });
  for (const a of ["publish", "variant", "propose"]) { assert.equal(t("viewer", a), false, a); assert.equal(t("contributor", a), true, a); }
  assert.equal(t("contributor", "updateEntry", true), true); assert.equal(t("contributor", "updateEntry", false), false); assert.equal(t("editor", "updateEntry", false), true);
  assert.equal(t("viewer", "updateEntry", true), false, "a demoted owner can no longer update");
  assert.equal(t("contributor", "archive", false), false); assert.equal(t("contributor", "archive", true), true); assert.equal(t("editor", "decideProposal"), true); assert.equal(t("contributor", "decideProposal", true), true);
  for (const a of ["manageContributors", "deleteForever", "transferOwnership"]) { assert.equal(t("editor", a, true), false, a); assert.equal(t("administrator", a), true, a); }
  assert.equal(t("viewer", "sync"), true); assert.equal(t("administrator", "launchMissiles"), false);
  assert.equal(parsePath(`actors/creatures/${A}.json`).kind, "entry"); assert.equal(parsePath("actors/creatures/Goblin.json").kind, "other"); assert.equal(parsePath(PATHS.snapshot(A, 3)).revision, 3);
});

test("guard: authorised pushes pass", () => {
  assert.ok(push("carol", (f) => f.set(`items/spells/${B}.json`, entry(B, "carol"))).ok, "a contributor publishes");
  const update = (actor) => push(actor, (f, before) => { f.set(`actors/npcs/${A}.json`, entry(A, "carol", 2)); f.set(PATHS.snapshot(A, 1), before.get(`actors/npcs/${A}.json`)); f.set("index.json", "{\"x\":1}"); });
  assert.ok(update("carol").ok, "the owner updates"); assert.ok(update("ed").ok, "an editor updates"); assert.ok(update("admin-gm").ok);
  assert.ok(push("carol", (f, before) => { f.set(PATHS.archived(A), before.get(`actors/npcs/${A}.json`)); f.delete(`actors/npcs/${A}.json`); }).ok, "the owner archives");
  assert.ok(push("dave", (f) => f.set(PATHS.proposal(A, P), JSON.stringify({ by: "dave", status: "pending", entry: A }))).ok, "a contributor proposes");
  assert.ok(push("admin-gm", (f) => { f.set("contributors/new.json", person("viewer")); f.delete(`assets/tokens/${"a".repeat(64)}.png`); f.set("README.md", "x"); }).ok, "an administrator manages");
  assert.ok(push("carol", (f) => f.set(`assets/icons/${"b".repeat(64)}.webp`, "IMG")).ok); assert.ok(push("dave", () => {}).ok, "nothing changed");
  assert.ok(judgePush({ actor: "anyone", before: new Map([["README.md", "x"]]), after: new Map([["README.md", "x"], ["manifest.json", manifest]]) }).ok, "an empty library may be initialised");
  const moved = push("carol", (f, before) => { f.delete(`actors/npcs/${A}.json`); f.set(`actors/merchants/${A}.json`, entry(A, "carol", 2)); f.set(PATHS.snapshot(A, 1), before.get(`actors/npcs/${A}.json`)); }); assert.ok(moved.ok, reasons(moved));
});

test("guard: denied attempts are each named", () => {
  const denied = (actor, change, pattern) => { const r = push(actor, change); assert.equal(r.ok, false, `${actor} should be refused`); assert.match(reasons(r), pattern); };
  denied("stranger", (f) => f.set(`items/spells/${B}.json`, entry(B, "stranger")), /Viewer may not/);
  denied("gone", (f) => f.set(`items/spells/${B}.json`, entry(B, "gone")), /Viewer may not/);
  denied("dave", (f, before) => { f.set(`actors/npcs/${A}.json`, entry(A, "carol", 2)); f.set(PATHS.snapshot(A, 1), before.get(`actors/npcs/${A}.json`)); }, /Only the owner, an Editor or an Administrator may update/);
  denied("carol", (f) => f.set(`actors/npcs/${A}.json`, entry(A, "carol", 2)), /previous revision must be kept/);
  denied("carol", (f, before) => { f.set(`actors/npcs/${A}.json`, entry(A, "carol", 5)); f.set(PATHS.snapshot(A, 1), before.get(`actors/npcs/${A}.json`)); }, /next revision/);
  denied("carol", (f, before) => { f.set(`actors/npcs/${A}.json`, entry(A, "carol", 2, { author: "mallory" })); f.set(PATHS.snapshot(A, 1), before.get(`actors/npcs/${A}.json`)); }, /original author/);
  denied("ed", (f, before) => { f.set(`actors/npcs/${A}.json`, entry(A, "ed", 2, { author: "carol" })); f.set(PATHS.snapshot(A, 1), before.get(`actors/npcs/${A}.json`)); }, /transfer ownership/);
  denied("dave", (f) => f.set(`items/spells/${B}.json`, entry(B, "carol")), /under the account that pushed/);
  denied("carol", (f) => f.delete(`actors/npcs/${A}.json`), /delete an entry permanently/);
  denied("ed", (f) => f.delete(`actors/npcs/${A}.json`), /delete an entry permanently/);
  denied("dave", (f, before) => { f.set(PATHS.archived(A), before.get(`actors/npcs/${A}.json`)); f.delete(`actors/npcs/${A}.json`); }, /may archive/);
  denied("carol", (f) => { f.set(PATHS.archived(A), entry(A, "carol", 1, { sum: "different" })); f.delete(`actors/npcs/${A}.json`); }, /archived copy must be the entry/);
  denied("ed", (f) => f.set("contributors/ed.json", person("administrator")), /Only an Administrator may change contributors/);
  denied("ed", (f) => f.set("manifest.json", JSON.stringify({ created: { by: "ed" } })), /manifest/);
  denied("carol", (f) => f.set(`assets/tokens/${"a".repeat(64)}.png`, "OTHER"), /may not be replaced/); denied("ed", (f) => f.delete(`assets/tokens/${"a".repeat(64)}.png`), /remove artwork/);
  denied("carol", (f) => f.set(".github/workflows/guard.yml", "off"), /Only an Administrator may change this file/);
  denied("dave", (f) => f.set(PATHS.proposal(A, P), JSON.stringify({ by: "carol", status: "pending", entry: A })), /under the account/);
  denied("dave", (f) => f.set(PATHS.proposal(A, P), JSON.stringify({ by: "dave", status: "approved", entry: A })), /submitted as pending/);
  denied("carol", (f) => f.set(`actors/npcs/${A}.json`, "{broken"), /not valid JSON/);
  // Promoting yourself and using the promotion in one push does not work: roles are read from before the push.
  denied("carol", (f) => { f.set("contributors/carol.json", person("administrator")); f.delete(`assets/tokens/${"a".repeat(64)}.png`); }, /Only an Administrator/);
});

test("guard: proposals are decided by the owner or an editor, withdrawn only by their author", () => {
  const withProposal = (actor, status, by = "dave") => { const before = base(); before.set(PATHS.proposal(A, P), JSON.stringify({ by: "dave", status: "pending", entry: A })); const after = new Map(before); after.set(PATHS.proposal(A, P), JSON.stringify({ by, status, entry: A })); return judgePush({ actor, before, after }); };
  assert.ok(withProposal("carol", "approved").ok, "the entry's owner"); assert.ok(withProposal("ed", "rejected").ok); assert.ok(withProposal("dave", "withdrawn").ok);
  assert.equal(withProposal("dave", "approved").ok, false, "nobody approves their own proposal to someone else's entry"); assert.equal(withProposal("carol", "withdrawn").ok, false);
  assert.equal(withProposal("ed", "approved", "ed").ok, false, "the author of a proposal may not be rewritten");
});

test("guard: the copy in the data-repository template is this module's file, byte for byte", () => {
  const a = fs.readFileSync(new URL("../module/roles.mjs", import.meta.url), "utf8"); const b = fs.readFileSync(new URL("../data-repo-template/.github/scripts/roles.mjs", import.meta.url), "utf8");
  assert.equal(a, b); assert.ok(!/^import /m.test(a), "self-contained: nothing to resolve inside the data repository");
});

const doc = () => { const g = goblin(); g.system.resources.hp.max = 65; g.system.combat.attack.other = 12; g.system.combat.defence.base = 18; return g; };

test("three-way: the brief's example — Hit Points 65/70/75, Attack 12/14/12, Defence 18/18/19", () => {
  const original = doc(); const local = doc(); const remote = doc();
  local.system.resources.hp.max = 70; remote.system.resources.hp.max = 75; local.system.combat.attack.other = 14; remote.system.combat.defence.base = 19;
  const t = threeWay(original, local, remote); const by = (label) => t.rows.find((r) => r.label === label);
  assert.deepEqual([by("system.resources.hp.max").text, by("system.resources.hp.max").kind], [{ base: "65", local: "70", remote: "75" }, "conflict"]);
  assert.deepEqual([by("system.combat.attack.other").text, by("system.combat.attack.other").kind], [{ base: "12", local: "14", remote: "12" }, "local"]);
  assert.deepEqual([by("system.combat.defence.base").text, by("system.combat.defence.base").kind], [{ base: "18", local: "18", remote: "19" }, "remote"]);
  assert.equal(t.rows.length, 3); assert.equal(t.conflicts, 1); assert.equal(t.needsDecision, 1);
  // Merge compatible changes: defence comes from the library, attack stays yours, the conflict waits for a decision.
  const merged = applyChoices(local, remote, t.rows);
  assert.equal(merged.document.system.combat.defence.base, 19); assert.equal(merged.document.system.combat.attack.other, 14); assert.equal(merged.document.system.resources.hp.max, 70); assert.deepEqual(merged.undecided.map((r) => r.label), ["system.resources.hp.max"]);
  const chosen = applyChoices(local, remote, t.rows, { [by("system.resources.hp.max").key]: "remote" }); assert.equal(chosen.document.system.resources.hp.max, 75); assert.equal(chosen.undecided.length, 0);
  assert.equal(applyChoices(local, remote, t.rows, {}, "theirs").document.system.combat.attack.other, 12, "Keep Remote Version"); assert.equal(applyChoices(local, remote, t.rows, {}, "mine").document.system.combat.defence.base, 18, "Retain Local Changes");
  assert.equal(local.system.resources.hp.max, 70, "inputs are not changed");
});

test("three-way: embedded items go by ID, never by name or position; structural changes are never merged silently", () => {
  const original = doc(); const local = doc(); const remote = doc();
  remote.items.reverse(); assert.equal(threeWay(original, local, remote).rows.length, 0, "order is not a change");
  const added = { _id: "newItemAAAAAAAAA", name: "Shortsword", type: "weapon", system: { damage: "1d8" }, flags: {}, effects: [] }; remote.items.push(added);
  const gone = remote.items.findIndex((i) => i.name === "Bravery"); const goneId = remote.items[gone]._id; remote.items.splice(gone, 1);
  remote.items.find((i) => i.name === "Nimble Escape").system.description = "Rewritten."; local.items.find((i) => i.name === "Nimble Escape").system.traits = "Reaction";
  remote.img = "@shared-asset/" + "f".repeat(64) + ".png"; remote.system.identity.languages = "Common";
  const t = threeWay(original, local, remote);
  assert.equal(t.rows.filter((r) => r.exists).length, 2, "one row per item added or removed, not one per field");
  assert.ok(t.rows.find((r) => r.label === "items[Shortsword]" && r.kind === "remote" && r.structural), "a second Shortsword is a different item");
  const merged = applyChoices(local, remote, t.rows);
  assert.equal(merged.document.items.length, local.items.length, "nothing structural is taken without a decision"); assert.equal(merged.undecided.length, 3, "item added, item removed, picture");
  assert.equal(merged.document.system.identity.languages, "Common"); const nimble = merged.document.items.find((i) => i.name === "Nimble Escape"); assert.equal(nimble.system.description, "Rewritten."); assert.equal(nimble.system.traits, "Reaction", "two different fields of one item merge");
  const all = applyChoices(local, remote, t.rows, Object.fromEntries(t.rows.map((r) => [r.key, "remote"])));
  assert.ok(all.document.items.some((i) => i._id === "newItemAAAAAAAAA")); assert.ok(!all.document.items.some((i) => i._id === goneId)); assert.equal(all.document.img, remote.img);
  assert.equal(all.document.items.filter((i) => i.name === "Shortsword").length, 2);
  assert.equal(defaultChoice({ kind: "conflict" }), "undecided"); assert.equal(defaultChoice({ kind: "remote", structural: true }), "undecided"); assert.equal(defaultChoice({ kind: "remote" }), "remote");
});

test("comparison: play state, identifiers, timestamps, this module's flags and key order are not differences", () => {
  const a = doc(); const b = JSON.parse(JSON.stringify(doc()));
  b.system.resources.hp.value = 3; b.system.resources.pp.value = 0; b.items[2].system.attackedThisTurn = true; b._id = "other"; b._stats = { modifiedTime: 9 }; b.ownership = { x: 3 }; b.flags = { ...(b.flags ?? {}), "trg-shared-library": { link: { id: "x" } } };
  b.img = a.img; b.items[0].flags = JSON.parse(JSON.stringify(b.items[0].flags), (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v));
  assert.deepEqual(diffDocuments(a, b), []);
  b.prototypeToken.texture.src = "trg-shared-library/assets/" + "e".repeat(64) + ".png"; a.prototypeToken.texture.src = "@shared-asset/" + "e".repeat(64) + ".png"; assert.deepEqual(diffDocuments(a, b), [], "a stored picture and its local copy are the same picture");
  b.system.resources.hp.max = 99; b.items.pop(); const d = diffDocuments(a, b); assert.equal(d.length, 2); assert.ok(flatten(a).size > 300);
  const s = summariseChanges(a, b); assert.equal(s.fields, 1); assert.equal(s.removed.length, 1); assert.match(describeSummary(s), /removed .*; 1 field changed/); assert.match(s.top[0], /hp\.max: 65 → 99/);
});

test("updating a world document: a patch of only what differs; other flag scopes, this module's link and play state are never in it", async () => {
  const { planUpdate, patch, resolveDeletes, DELETE } = await import("../module/apply-plan.mjs");
  const current = doc(); current._id = "worldActorAAAAAA"; current.ownership = { default: 0, gm: 3 }; current.folder = "folderAAAAAAAAAA";
  current.flags = { "trg-prime": { a: 1, stale: true, deep: { x: 1, y: 2 } }, "fiends-and-fables-prime": { validation: { hp: 30 } }, "some-other-module": { keep: true }, "trg-shared-library": { link: { id: "SharedGoblin0001", pack: "bestiary", revision: 4, role: "source" } } };
  current.system.resources.hp.value = 7; current.items[2].system.attackedThisTurn = true;
  const target = JSON.parse(JSON.stringify(current)); delete target._id; delete target.ownership; delete target.folder; delete target.flags["some-other-module"]; delete target.flags["trg-shared-library"];
  assert.equal(planUpdate(current, target, "Actor").touched, false, "a document already equal to its target is left completely alone");
  target.flags["trg-prime"] = { a: 2, deep: { x: 1 } }; target.system.resources.hp.max = 80; target.system.resources.hp.value = 80; target.items[2].system.attackedThisTurn = false; target.items[2].system.damage = "2d6"; target.items[2].flags = { ...(target.items[2].flags ?? {}), "trg-prime": { ...(target.items[2].flags?.["trg-prime"] ?? {}), rune: 1 } };
  target.items[0].effects = [{ _id: "newEffectAAAAAAA", name: "New", changes: [] }]; const removed = target.items.pop(); target.items.push({ _id: "newItemAAAAAAAAA", name: "Net", type: "weapon", system: {}, effects: [], flags: { "trg-shared-library": { entry: 1 } } });
  target.flags["trg-shared-library"] = { link: { id: "ATTACKERATTACKER" } }; target.name = "Renamed";
  const plan = planUpdate(current, target, "Actor");
  assert.deepEqual(plan.update, { name: "Renamed", system: { resources: { hp: { max: 80 } } }, flags: { "trg-prime": { a: 2, deep: { y: DELETE }, stale: DELETE } } }, "exactly the leaves that differ: no other flag scope, no link, no current hit points, nothing whole");
  const items = plan.lists.find((l) => l.key === "items"); assert.deepEqual(items.remove, [removed._id]); assert.deepEqual(items.create.map((i) => i._id), ["newItemAAAAAAAAA"]); assert.deepEqual(items.create[0].flags, {}, "a created item carries nothing of this module's");
  assert.deepEqual(items.change, [{ _id: target.items[2]._id, system: { damage: "2d6" }, flags: { "trg-prime": { rune: 1 } } }], "an item's play state is not in its patch either");
  assert.deepEqual(items.nested.map((n) => [n.parentId, n.create.length]), [[target.items[0]._id, 1]], "effects on an item are reconciled on the item, so the item is never recreated");
  assert.equal(plan.lists.find((l) => l.key === "effects"), undefined);
  assert.deepEqual(patch({ a: [1, 2], b: { c: 1 } }, { a: [2, 1], b: { c: 1 }, d: null }), { a: [2, 1] }, "lists are written whole; equal branches are not written; an empty value is not a change from nothing");
  assert.deepEqual(resolveDeletes(plan.update.flags, (k) => [`-=${k}`, null]), { "trg-prime": { a: 2, deep: { "-=y": null }, "-=stale": null } });
  const text = JSON.stringify(plan); assert.ok(!text.includes("some-other-module") && !text.includes("ATTACKERATTACKER") && !text.includes("fiends-and-fables-prime"));
  const src = (await import("node:fs")).readFileSync(new URL("../module/local.mjs", import.meta.url), "utf8"); assert.ok(!/recursive:\s*false/.test(src.replace(/\/\/.*$/gm, "")), "world documents are never updated with replace-instead-of-merge");
});
