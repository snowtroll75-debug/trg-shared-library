import test from "node:test"; import assert from "node:assert/strict";
import { judge, summarise, gate, record, findingId, canAcknowledge, CHECKLIST } from "../module/validation.mjs";
import { Publisher } from "../module/publish.mjs";
import { LibraryError } from "../module/log.mjs";
import { installation, seeded } from "./fakes.mjs";
import fs from "node:fs";

const clean = (over = {}) => ({ documentType: "Actor", type: "npc", name: "Goblin", typeKnown: true, knownTypes: ["npc", "character"], system: { id: "trg-prime", version: "3.721.99" }, construct: { ok: true }, models: [{ where: "Item: Bite", name: "Bite", type: "weapon", known: true, failures: [] }],
  effects: [{ where: "Goblin → Racial", effect: "Racial", key: "system.attributes.dexterity.racial", exists: true }], references: [{ ref: "Compendium.trg-prime.feats.Item.AAAAAAAAAAAAAAAA", where: "Goblin", provenance: false, resolved: true }], requires: [], publication: [],
  calculated: [{ label: "Hit Points", path: "system.resources.hp.max", value: 86 }, { label: "Attack", path: "system.combat.attack.total", value: 14 }], broken: [], published: [],
  codex: { applies: true, available: true, version: "0.21.2", kind: "creature", storedDP: 401, calculatedDP: 401, storedEL: 8, calculatedEL: 8, problems: [], unresolved: [], unmatched: [], provisional: false, source: "TRG Prime Codex 3.17, Chapter 11" }, notChecked: CHECKLIST.creature, ...over });
const by = (findings, check) => findings.filter((f) => f.check === check);
const status = (probe, acks) => summarise(judge(probe), acks).status;

test("a sound creature passes, and what no engine checks is listed without deciding the verdict", () => {
  const f = judge(clean()); const s = summarise(f);
  assert.equal(s.status, "information", "the only remark is the list of calculated statistics");
  assert.equal(s.usable, true); assert.equal(s.open, 0); assert.deepEqual(gate(s), { allow: true, confirm: false, reason: null });
  assert.equal(by(f, "dp")[0].severity, "passed"); assert.equal(by(f, "el")[0].severity, "passed"); assert.equal(by(f, "model")[0].severity, "passed"); assert.equal(by(f, "effectKey")[0].severity, "passed"); assert.equal(by(f, "link")[0].severity, "passed");
  const standing = by(f, "notChecked")[0]; assert.equal(standing.severity, "unverified"); assert.equal(standing.standing, true); assert.match(standing.current, /racial modifiers/);
  assert.equal(s.counts.unverified, 1, "counted, though it does not decide the verdict");
});

test("the brief's example: Design Points 385 against 401 and Effective Level 7 against 8 are warnings; equal values pass", () => {
  const f = judge(clean({ codex: { ...clean().codex, storedDP: 385, storedEL: 7 }, published: [{ key: "hp", label: "Hit Points", path: "system.resources.hp.max", stored: 86, calculated: 86 }, { key: "defence", label: "Defence", path: "p", stored: 14, calculated: 15 }] }));
  const dp = by(f, "dp")[0]; assert.equal(dp.severity, "warning"); assert.equal(dp.current, 385); assert.equal(dp.expected, 401); assert.match(dp.title, /recorded 385, calculated 401/); assert.match(dp.reference, /Codex 3\.17/);
  const el = by(f, "el")[0]; assert.equal(el.severity, "warning"); assert.equal(el.current, 7); assert.equal(el.expected, 8);
  assert.equal(by(f, "published.hp")[0].severity, "passed"); assert.equal(by(f, "published.defence")[0].severity, "warning");
  for (const x of [dp, el]) for (const key of ["id", "title", "location", "explanation", "suggestion", "reference"]) assert.ok(x[key], key);
  assert.equal(summarise(f).status, "warning"); assert.equal(summarise(f).open, 3);
});

test("the Codex is never guessed at: absent, failing, incomplete or silent each say so", () => {
  assert.equal(by(judge(clean({ codex: { applies: true, available: false } })), "available")[0].severity, "unverified");
  assert.equal(status(clean({ codex: { applies: true, available: false } })), "unverified", "the library still works without the Codex, and says what it could not check");
  const failed = by(judge(clean({ codex: { applies: true, available: true, kind: "creature", error: "Unknown natural attack or size." } })), "error")[0]; assert.equal(failed.severity, "unverified"); assert.match(failed.current, /Unknown natural attack/);
  const partial = judge(clean({ codex: { ...clean().codex, storedDP: 385, unresolved: ["Aura of Dread"] } }));
  assert.equal(by(partial, "unresolved")[0].severity, "unverified"); assert.equal(by(partial, "dp")[0].severity, "unverified", "an incomplete total is not compared"); assert.equal(by(partial, "el")[0].severity, "unverified");
  assert.equal(by(judge(clean({ codex: { ...clean().codex, storedDP: 0, storedEL: null } })), "dp")[0].severity, "information");
  assert.equal(by(judge(clean({ codex: { ...clean().codex, problems: ["Lich Template has no value recorded"] } })), "problem")[0].severity, "warning");
  assert.equal(judge(clean({ codex: { applies: false } })).filter((f) => f.area === "codex").length, 0);
  const noType = by(judge(clean({ codex: { applies: true, available: true, kind: "creature", noType: true } })), "noType")[0]; assert.equal(noType.severity, "unverified"); assert.equal(noType.standing, true);
  const item = judge(clean({ documentType: "Item", type: "spell", calculated: [], codex: { applies: true, available: true, kind: "design", recorded: false }, notChecked: CHECKLIST.spell }));
  assert.equal(by(item, "design")[0].severity, "unverified"); assert.equal(summarise(item).status, "passed", "an official spell with no design record is not thereby 'Unverified'");
  const designed = judge(clean({ documentType: "Item", type: "feat", codex: { applies: true, available: true, kind: "design", recorded: true, problems: ["An archetype feat must specify its Progression requirements"], gaps: ["Record the comparator"], total: 4 } }));
  assert.equal(by(designed, "designProblem")[0].severity, "warning"); assert.equal(by(designed, "designGap")[0].severity, "information");
});

test("what cannot be used is Critical, and Critical cannot be accepted, published or imported", () => {
  const unknown = judge(clean({ typeKnown: false, type: "mech", construct: null }));
  assert.equal(by(unknown, "type")[0].severity, "critical");
  const broken = judge(clean({ construct: { ok: false, error: "name: may not be undefined" } })); assert.equal(by(broken, "construct")[0].severity, "critical"); assert.match(by(broken, "construct")[0].current, /may not be undefined/);
  const foreign = judge(clean({ requires: [{ label: "dnd5e", status: "incompatible", note: "Made for the system \"dnd5e\"." }] })); assert.equal(by(foreign, "system")[0].severity, "critical");
  for (const f of [unknown, broken, foreign]) {
    const critical = f.find((x) => x.severity === "critical"); assert.equal(canAcknowledge(critical), false);
    const s = summarise(f, [{ id: critical.id, by: "gm", at: "now" }]); assert.equal(s.status, "critical"); assert.equal(s.usable, false); assert.deepEqual(gate(s), { allow: false, confirm: false, reason: "critical" });
  }
});

test("errors and warnings: an unknown embedded type, a rejected value, a missing module, a broken calculation, a dead effect key, a dead link", () => {
  const f = judge(clean({ models: [{ where: "Item: Laser", name: "Laser", type: "raygun", known: false }, { where: "Item: Bite", name: "Bite", type: "weapon", known: true, failures: [{ path: "img", message: "must be a file path" }] }],
    requires: [{ label: "Eldritch Arts", status: "missing", note: "Not installed." }, { label: "TRG Prime 3.800.0", status: "unresolved", note: "this world has 3.721.99" }], broken: [{ label: "Defence", path: "system.combat.defence.total", value: NaN }],
    effects: [{ where: "x", effect: "Rage", key: "system.combat.atack.total", exists: false }, { where: "y", effect: "Flag", key: "flags.trg-prime.x", exists: null }],
    references: [{ ref: "Compendium.gone.pack.Item.AAAAAAAAAAAAAAAA", where: "Goblin", provenance: false, resolved: false }, { ref: "Compendium.gone.pack.Actor.BBBBBBBBBBBBBBBB", where: "Goblin", provenance: true, resolved: false }] }));
  assert.equal(by(f, "embeddedType")[0].severity, "error"); assert.equal(by(f, "model")[0].severity, "error"); assert.equal(by(f, "model").length, 1, "no 'accepted' line when something was rejected");
  assert.equal(by(f, "module")[0].severity, "error"); assert.equal(by(f, "version")[0].severity, "warning"); assert.equal(by(f, "calculated")[0].severity, "error"); assert.equal(by(f, "calculated").length, 1, "no list of statistics when one could not be calculated");
  assert.equal(by(f, "effectKey")[0].severity, "warning"); assert.equal(by(f, "effectKey")[0].current, "system.combat.atack.total"); assert.equal(by(f, "effectKeyOther")[0].severity, "unverified");
  assert.equal(by(f, "link")[0].severity, "warning"); assert.equal(by(f, "source")[0].severity, "information");
  const s = summarise(f); assert.equal(s.status, "error"); assert.equal(gate(s).confirm, true); assert.equal(gate(s).errors, 4);
});

test("a Gamesmaster may mark a Warning or Error as intended; the mark is tied to the values and never hides the finding", () => {
  const probe = clean({ codex: { ...clean().codex, storedDP: 385 } }); const f = judge(probe); const dp = by(f, "dp")[0];
  const acked = summarise(f, [{ id: dp.id, by: "graham", at: "2026-12-25T18:00:00Z", note: "Deliberately under budget" }]);
  assert.equal(acked.status, "information"); assert.equal(acked.open, 0); assert.equal(acked.acknowledged, 1); assert.equal(acked.counts.warning, 1, "still counted and still shown");
  assert.equal(acked.findings.find((x) => x.id === dp.id).acknowledged.note, "Deliberately under budget");
  const changed = by(judge(clean({ codex: { ...clean().codex, storedDP: 300 } })), "dp")[0]; assert.notEqual(changed.id, dp.id, "different values, different finding");
  assert.equal(summarise(judge(clean({ codex: { ...clean().codex, storedDP: 300 } })), [{ id: dp.id, by: "graham", at: "x" }]).status, "warning");
  assert.equal(findingId("codex", "dp", "Design Points", 385, 401), dp.id, "stable from one test to the next");
  const passed = by(f, "el")[0]; assert.equal(summarise(f, [{ id: passed.id, by: "x", at: "y" }]).findings.find((x) => x.id === passed.id).acknowledged, null, "only a Warning or Error can be marked");
  const r = record(acked, { by: "graham", at: "2026-12-25T18:00:00Z", system: "3.721.99", codex: "0.21.2" });
  assert.equal(r.status, "information"); assert.equal(r.acknowledged.length, 1); assert.equal(r.acknowledged[0].severity, "warning"); assert.equal(r.codex, "0.21.2"); assert.ok(!("findings" in r), "the record is a verdict, not the report");
});

test("publication: the verdict is stored with the entry and listed in the index; unusable content is stopped whatever started the publication", async () => {
  const gh = seeded(); const a = installation(gh); const seen = [];
  a.publisher.validate = async (entry, request) => { seen.push([entry.name, request.acknowledged]); if (entry.name === "Broken") throw new LibraryError("validation.critical", "\"Broken\" cannot be published: the system cannot open this document."); return { status: "warning", counts: { warning: 1 }, at: "2026-12-25T18:00:00Z", by: "gm-a", system: "3.721.99", codex: null, acknowledged: [] }; };
  const req = (name) => ({ source: { _id: "worldItemAAAAAAAA".slice(0, 16), name, type: "gear", system: {}, flags: {} }, documentType: "Item", pack: "equipment", mode: "new", meta: {}, options: {}, acknowledged: [{ id: "x" }] });
  const out = await a.publisher.publish([req("Rope")]); const files = gh.files();
  const entry = JSON.parse(files[out.published[0].path]); assert.equal(entry.validation.status, "warning"); assert.equal(entry.validation.by, "gm-a");
  assert.equal(JSON.parse(files["index.json"]).entries[out.published[0].id].validation, "warning"); assert.deepEqual(seen[0], ["Rope", [{ id: "x" }]]);
  const again = await a.publisher.publish([{ ...req("Rope"), mode: "update", id: out.published[0].id, baseRevision: 1 }]); assert.equal(again.published.length, 0, "the same document with the same marks is unchanged");
  a.publisher.validate = async () => ({ status: "information", counts: {}, at: "x", by: "gm-a", system: "3.721.99", codex: null, acknowledged: [{ id: "codex.dp.abc", by: "gm-a", at: "x", note: "meant" }] });
  const marked = await a.publisher.publish([{ ...req("Rope"), mode: "update", id: out.published[0].id, baseRevision: 1 }]); assert.equal(marked.published.length, 1, "marking a finding as intended is a change to publish"); assert.equal(marked.published[0].revision, 2);
  a.publisher.validate = async (entry) => { if (entry.name === "Broken") throw new LibraryError("validation.critical", "x"); return null; };
  const before = gh.commits?.length ?? Object.keys(gh.files()).length;
  await assert.rejects(a.publisher.publish([req("Broken")]), (e) => e.code === "validation.critical");
  assert.equal(gh.commits?.length ?? Object.keys(gh.files()).length, before, "nothing was committed");
  const plain = new Publisher({ github: a.publisher.github, author: a.publisher.author, context: a.publisher.context, io: a.publisher.io }); assert.equal(plain.validate, null, "validation is optional: the library works without it");
});

test("validation never changes a document: the judging code has no way to, and the gathering code only builds in memory", () => {
  const pure = fs.readFileSync(new URL("../module/validation.mjs", import.meta.url), "utf8"); assert.ok(!/\bgame\.|foundry\.|\.update\(|\.create\(/.test(pure), "validation.mjs is free of Foundry");
  const live = fs.readFileSync(new URL("../module/validate-live.mjs", import.meta.url), "utf8");
  for (const banned of [/\.update\(/, /\.create\(/, /createEmbeddedDocuments/, /\.delete\(/, /\.roll\(/, /new Roll\(/, /Hooks\.call/, /\beval\(/, /new Function/]) assert.ok(!banned.test(live), String(banned));
  assert.match(live, /foundry\.utils\.deepClone/, "the data handed in is copied before anything is built from it");
});
