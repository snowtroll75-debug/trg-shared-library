import test from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs";
import { listedDamageTypes, failed, judgeAttack, judgeCondition, judgeDamage, judgeHealing, judgeToggle, NOT_ATTEMPTED, partial, record, STATUS, summarise, unsupported, untested, verified } from "../module/automation.mjs";

test("Verified needs something seen: it cannot be built from a field being present", () => {
  assert.throws(() => verified("rolls", "Attack: Bite", ""), /without an observation/); assert.throws(() => verified("rolls", "Attack: Bite", null), /without an observation/); assert.throws(() => verified("rolls", "Attack: Bite", "   "), /without an observation/);
  assert.equal(verified("rolls", "Attack: Bite", "d20 16, total 27").evidence, "d20 16, total 27");
  const src = fs.readFileSync(new URL("../module/automation.mjs", import.meta.url), "utf8");
  assert.ok(!/\bgame\.|foundry\./.test(src), "the judging is free of Foundry");
  assert.equal((src.match(/make\("verified"/g) ?? []).length, 1, "the only way to a Verified result is verified()");
});

test("an attack is Verified by the card the system posted, never by the weapon existing", () => {
  const ok = judgeAttack({ name: "Shortsword", card: { type: "attack", total: 27, d20: 16 }, asked: ['"Shortsword — Versatile": Attack'] });
  assert.equal(ok.status, "verified"); assert.match(ok.evidence, /d20 16, total 27/); assert.deepEqual(ok.asked, ['"Shortsword — Versatile": Attack']);
  assert.equal(judgeAttack({ name: "Bite" }).status, "partial", "no error and no card is not a pass");
  assert.equal(judgeAttack({ name: "Bite", card: { type: "attack", total: null } }).status, "partial"); assert.equal(judgeAttack({ name: "Bite", card: { type: "save", total: 12 } }).status, "partial");
  assert.equal(judgeAttack({ name: "Bite", error: "x is not a function" }).status, "failed"); assert.match(judgeAttack({ name: "Bite", error: "x is not a function" }).detail, /x is not a function/);
  assert.equal(judgeAttack({ name: "Bow", refused: ["No ammunition."] }).status, "partial"); assert.match(judgeAttack({ name: "Bow", refused: ["No ammunition."] }).detail, /No ammunition/);
  assert.equal(judgeAttack({ name: "Bite", timedOut: true }).status, "untested");
  assert.equal(judgeAttack({ name: "Bite", error: "boom", card: { type: "attack", total: 20 } }).status, "failed", "an error outranks a card");
});

test("defences are judged by hit points that moved", () => {
  const by = (list, title) => list.find((t) => t.title === title);
  const good = judgeDamage({ amount: 10, plain: 10, typed: [{ list: "immunities", type: "fire", hpLost: 0, steps: "immune to fire" }, { list: "resistances", type: "cold", hpLost: 5 }, { list: "weaknesses", type: "acid", hpLost: 15 }] });
  assert.deepEqual(good.map((t) => t.status), ["verified", "verified", "verified", "verified"]); assert.match(by(good, "Immunity: fire").evidence, /10 fire damage removed 0 hit points \(immune to fire\)/);
  const bad = judgeDamage({ amount: 10, plain: 10, typed: [{ list: "immunities", type: "fire", hpLost: 10 }, { list: "resistances", type: "cold", hpLost: 10 }, { list: "weaknesses", type: "acid", hpLost: 10 }] });
  assert.deepEqual(bad.map((t) => t.status), ["verified", "failed", "failed", "failed"]); assert.match(by(bad, "Resistance: cold").detail, /did not apply it/);
  assert.equal(judgeDamage({ amount: 10, plain: 7 })[0].status, "failed"); assert.equal(judgeDamage({ amount: 10, plain: null })[0].status, "untested");
  assert.equal(judgeDamage({ amount: 10, plain: 10, typed: [{ list: "immunities", type: "fire", hpLost: null }] })[1].status, "untested");
  const blocked = judgeDamage({ amount: 10, plain: 10, typed: [{ list: "weaknesses", type: "electricity", hpLost: 0, blocked: true, steps: "immune to non-magical attack forms" }] })[1];
  assert.equal(blocked.status, "untested", "stopped by an unrelated immunity: not a failure of the weakness"); assert.match(blocked.detail, /Another immunity/);
  assert.equal(judgeHealing({ amount: 5, before: 20, after: 25, max: 30 }).status, "verified"); assert.equal(judgeHealing({ amount: 5, before: 28, after: 30, max: 30 }).status, "verified", "healing stops at the maximum");
  assert.equal(judgeHealing({ amount: 5, before: 20, after: 20, max: 30 }).status, "failed"); assert.equal(judgeHealing({ amount: 5, before: NaN, after: 3, max: 30 }).status, "untested");
});

test("a condition must be held after it is applied and gone after it is removed", () => {
  assert.equal(judgeCondition({ key: "frightened", held: true, heldAfterRemoval: false }).status, "verified");
  assert.equal(judgeCondition({ key: "frightened", held: false, heldAfterRemoval: false }).status, "failed"); assert.equal(judgeCondition({ key: "frightened", held: true, heldAfterRemoval: true }).status, "failed");
  assert.equal(judgeCondition({ key: "frightened", held: true, heldAfterRemoval: false, error: "boom" }).status, "failed");
});

test("an Active Effect or a piece of equipment is Verified only when a statistic moved", () => {
  const moved = judgeToggle({ kind: "effect", name: "Goblin: racial ability modifiers", watched: 2, changed: [{ label: "attributes.dexterity.racial", off: "0", on: "1" }] });
  assert.equal(moved.status, "verified"); assert.match(moved.evidence, /attributes\.dexterity\.racial 0 → 1/);
  const still = judgeToggle({ kind: "effect", name: "Power Attack", watched: 0, changed: [] }); assert.equal(still.status, "partial"); assert.match(still.detail, /conditional/);
  assert.equal(judgeToggle({ kind: "equip", name: "Padded", watched: 12, changed: [{ label: "Defence", off: "21", on: "22" }] }).status, "verified");
  assert.equal(judgeToggle({ kind: "equip", name: "Cloak", watched: 12, changed: [] }).status, "partial"); assert.equal(judgeToggle({ kind: "effect", name: "X", error: "boom" }).status, "failed");
  assert.match(judgeToggle({ kind: "equip", name: "A", changed: Array.from({ length: 8 }, (_, i) => ({ label: `s${i}`, off: "0", on: "1" })) }).evidence, /and 2 more/);
});

test("the verdict: one failure fails; Verified needs nothing half-seen; what was not attempted is always said", () => {
  const v = verified("rolls", "a", "seen"); const p = partial("effects", "b", "why"); const f = failed("defences", "c", "why"); const u = untested("magic", "d", "why"); const x = unsupported("other", "e", "why");
  assert.equal(summarise([v, u]).status, "verified", "untested items do not take away what was seen, and are counted"); assert.equal(summarise([v, u]).counts.untested, 1);
  assert.equal(summarise([v, p, u]).status, "partial"); assert.equal(summarise([p]).status, "partial"); assert.equal(summarise([v, p, f]).status, "failed"); assert.equal(summarise([f]).status, "failed");
  assert.equal(summarise([u]).status, "untested"); assert.equal(summarise([]).status, "untested"); assert.equal(summarise([x]).status, "unsupported"); assert.equal(summarise([x, u]).status, "untested");
  assert.deepEqual(STATUS, ["verified", "partial", "failed", "unsupported", "untested"]);
  const said = NOT_ATTEMPTED.map(([, title]) => title).join(" | "); for (const word of ["critical", "fumbles", "Saves", "area", "Reactions", "Damage reduction", "Duration", "Player"]) assert.match(said, new RegExp(word, "i"), word);
  assert.deepEqual(record(summarise([v]), { by: "gm", at: "t", system: "3.721.99", revision: 2 }), { status: "verified", counts: { verified: 1, partial: 0, failed: 0, unsupported: 0, untested: 0 }, by: "gm", at: "t", system: "3.721.99", revision: 2 });
});

test("the run is confined to its sandbox and always cleans up", () => {
  const live = fs.readFileSync(new URL("../module/automation-live.mjs", import.meta.url), "utf8");
  assert.match(live, /finally \{[\s\S]*Hooks\.off\("createChatMessage"[\s\S]*messageMode", modeBefore[\s\S]*actor\.delete[\s\S]*folder\.delete/, "hook, message mode, actors and folder are restored in a finally block");
  assert.ok(!/\bdoc\.(update|delete|createEmbeddedDocuments|updateEmbeddedDocuments|deleteEmbeddedDocuments)\(/.test(live), "the document under test is never written to");
  for (const call of live.match(/\b(\w+)\.(update|deleteEmbeddedDocuments)\(/g) ?? []) assert.match(call, /^(target|effect|item)\./, `${call} acts on a sandbox copy`);
  assert.match(live, /if \(!game\.user\.isGM\) throw/); assert.match(live, /"messageMode", "gm"/); assert.ok(!/castSpell\(/.test(live), "no spell is cast unattended");
  assert.ok(!/\beval\(|new Function|\.execute\(/.test(live), "nothing downloaded is run: no macro, no script");
});

test("only an entry that is exactly a damage type is dealt as damage: cold iron is not cold", () => {
  const known = ["cold", "fire", "acid", "good", "physical", "slashing"];
  assert.deepEqual(listedDamageTypes("good, order, cold iron", known), { types: ["good"], skipped: ["order", "cold iron"] });
  assert.deepEqual(listedDamageTypes("Fire 5; cold (magical only), Acid", known), { types: ["fire", "cold", "acid"], skipped: [] });
  assert.deepEqual(listedDamageTypes("critical hits, precision damage, mental effects", known), { types: [], skipped: ["critical hits", "precision damage", "mental effects"] });
  assert.deepEqual(listedDamageTypes("all damage (force, essence)", known), { types: [], skipped: ["all damage"] });
  assert.deepEqual(listedDamageTypes("", known), { types: [], skipped: [] }); assert.deepEqual(listedDamageTypes("fire, fire", known).types, ["fire"]);
  assert.deepEqual(listedDamageTypes("firestorm, slashing weapons", known), { types: [], skipped: ["firestorm", "slashing weapons"] });
});
