import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { DEFAULT_CONNECTION, SHARED_PACKS, packCollection, compareVersions, KNOWN_SOURCEBOOKS, MODULE_ID } from "../module/constants.mjs";
import { planPacks } from "../module/packs.mjs";
import { checkCompatibility, detectSourcebooks } from "../module/compat.mjs";
import { SETTINGS, registerSettings, validRelayUrl, validClientId, validRepoPart } from "../module/settings.mjs";
import { redact, log, LibraryError } from "../module/log.mjs";

test("pack table: every pack the brief names, unique keys and repository folders", () => {
  const labels = SHARED_PACKS.map((p) => p.label.replace(/^Shared /, ""));
  for (const name of ["PCs", "NPCs", "Bestiary", "Merchants", "Weapons", "Armour", "Shields", "Equipment", "Consumables", "Magical Items", "Runes", "Spells", "Feats", "Abilities", "Backgrounds", "Races", "Heritages", "Classes", "Archetypes", "Formulas", "Journals", "Roll Tables"]) assert.ok(labels.includes(name), name);
  assert.ok(SHARED_PACKS.every((p) => p.label.startsWith("Shared ")));
  assert.equal(new Set(SHARED_PACKS.map((p) => p.key)).size, SHARED_PACKS.length);
  assert.equal(new Set(SHARED_PACKS.map((p) => p.repo)).size, SHARED_PACKS.length);
  assert.equal(SHARED_PACKS.filter((p) => p.type === "Actor").length, 4);
});

test("pack table: item sub-types are the system's real ones, and every one has a home", () => {
  const real = ["weapon", "armour", "shield", "gear", "consumable", "ammunition", "spell", "feat", "ability", "skill", "class", "race", "heritage", "background", "origin", "divine-aspect", "wizard-school", "affliction", "creature-type"];
  const used = new Set(SHARED_PACKS.filter((p) => p.type === "Item").flatMap((p) => p.types));
  for (const t of used) assert.ok(real.includes(t), `${t} is not a TRG Prime item type`);
  for (const t of real) assert.ok(used.has(t), `${t} has no shared pack`);
});

test("planPacks: creates only what is missing, never duplicates, reports a wrong type", () => {
  assert.equal(planPacks([]).create.length, SHARED_PACKS.length);
  const all = SHARED_PACKS.map((p) => ({ id: packCollection(p.key), type: p.type }));
  const done = planPacks(all); assert.equal(done.create.length, 0); assert.equal(done.present.length, SHARED_PACKS.length);
  const partial = planPacks([{ id: "world.shared-spells", type: "Item" }, { id: "world.shared-npcs", type: "Item" }, { id: "trg-prime.spells", type: "Item" }]);
  assert.equal(partial.create.length, SHARED_PACKS.length - 2); assert.deepEqual(partial.mismatched.map((m) => m.spec.key), ["npcs"]);
  assert.ok(!partial.create.some((p) => p.key === "npcs"), "a mismatched pack is left alone, not recreated");
});

test("compatibility: Foundry 14 and TRG Prime only", () => {
  assert.equal(checkCompatibility({ generation: 14, systemId: "trg-prime", systemVersion: "3.721.99" }).ok, true);
  assert.equal(checkCompatibility({ generation: 13, systemId: "trg-prime", systemVersion: "3.721.99" }).problems[0].code, "foundry");
  assert.equal(checkCompatibility({ generation: 14, systemId: "pf2e", systemVersion: "7.0.0" }).problems[0].code, "system");
  assert.equal(checkCompatibility({ generation: 14, systemId: "trg-prime", systemVersion: "3.699.0" }).problems[0].code, "systemVersion");
  assert.equal(compareVersions("3.721.100", "3.721.99"), 1); assert.equal(compareVersions("v1.0.0", "1.0"), 0); assert.equal(compareVersions("0.9", "0.10"), -1);
});

test("sourcebooks: found by real ID, never by title; unknown TRG modules are still listed", () => {
  const found = detectSourcebooks([{ id: "fiends-and-fables-prime", title: "X", active: true, version: "0.50.6", systems: ["trg-prime"] }, { id: "fiends-and-fables", title: "Fiends & Fables Prime", active: true, version: "9", systems: [] }, { id: "trg-relics-and-wonders", title: "Relics & Wonders", active: true, version: "0.1.0", systems: ["trg-prime"] }, { id: "dice-so-nice", title: "DSN", active: true, version: "5", systems: [] }]);
  assert.equal(found.find((b) => b.id === "fiends-and-fables-prime").active, true);
  assert.equal(found.find((b) => b.id === "trg-prime-codex").installed, false);
  assert.ok(found.some((b) => b.id === "trg-relics-and-wonders" && b.unrecognised));
  assert.ok(!found.some((b) => b.id === "dice-so-nice" || b.id === "fiends-and-fables"));
  assert.equal(KNOWN_SOURCEBOOKS.length, 9);
});

test("settings: the brief's defaults, and nothing that could hold a credential", () => {
  const d = Object.fromEntries(SETTINGS.map((s) => [s.key, s.default]));
  for (const on of ["enabled", "loginCheck", "autoSync", "downloadNew", "applyApprovedUpdates", "downloadArtwork", "dependencyChecks", "validation", "notifications"]) assert.equal(d[on], true, on);
  for (const off of ["autoPublish", "updateWorldDocuments", "localDeletion", "includeGmNotes", "debug", "playerManagement"]) assert.equal(d[off], false, off);
  assert.equal(d.syncMinutes, 15);
  assert.ok(!SETTINGS.some((s) => /token|secret|password|credential/i.test(s.key)));
  const en = JSON.parse(fs.readFileSync(new URL("../lang/en.json", import.meta.url)));
  for (const s of SETTINGS.filter((x) => x.config)) { assert.ok(en[`TRGSL.setting.${s.key}.name`], s.key); assert.ok(en[`TRGSL.setting.${s.key}.hint`], s.key); }
});

test("settings: a player's menu shows none of the Gamesmaster's client settings", () => {
  const seen = (isGM) => { const out = []; registerSettings({ register: (m, k, data) => { assert.equal(m, MODULE_ID); if (data.config) out.push(`${data.scope}:${k}`); } }, { isGM }); return out; };
  assert.ok(seen(true).includes("client:debug"));
  assert.deepEqual(seen(false).filter((k) => k.startsWith("client:")), []);
});

test("the built-in connection is valid, public-only, and is what a fresh world starts with", () => {
  assert.ok(validRepoPart(DEFAULT_CONNECTION.repoOwner)); assert.ok(validRepoPart(DEFAULT_CONNECTION.repoName));
  assert.ok(validClientId(DEFAULT_CONNECTION.clientId)); assert.ok(validRelayUrl(DEFAULT_CONNECTION.relayUrl)); assert.ok(DEFAULT_CONNECTION.relayUrl.startsWith("https://"));
  assert.deepEqual(Object.keys(DEFAULT_CONNECTION).sort(), ["clientId", "relayUrl", "repoBranch", "repoName", "repoOwner"]);
  assert.ok(!/gh[pousr]_|github_pat_|secret|BEGIN [A-Z ]*PRIVATE KEY/.test(JSON.stringify(DEFAULT_CONNECTION)));
  const d = Object.fromEntries(SETTINGS.map((s) => [s.key, s.default]));
  for (const k of Object.keys(DEFAULT_CONNECTION)) assert.equal(d[k], DEFAULT_CONNECTION[k], k);
  assert.equal(d.setupComplete, false, "a Gamesmaster still signs in and confirms before anything syncs");
});

test("wizard field checks", () => {
  assert.ok(validRelayUrl("https://trarisgames.co.uk/shared-library/relay.php")); assert.ok(validRelayUrl("http://localhost:8099/relay.php"));
  assert.ok(!validRelayUrl("http://example.com/relay.php")); assert.ok(!validRelayUrl("relay.php"));
  assert.ok(validClientId("Iv23" + "a".repeat(16))); assert.ok(validClientId("Iv1." + "a".repeat(16))); assert.ok(!validClientId("ghp_" + "a".repeat(36))); assert.ok(!validClientId(""));
  assert.ok(validRepoPart("trg-shared-library-data")); assert.ok(!validRepoPart("a/b")); assert.ok(!validRepoPart(""));
});

test("redaction: tokens never reach the log, an error message or diagnostics", () => {
  const secrets = ["ghu_" + "A".repeat(36), "ghr_" + "B".repeat(36), "ghp_" + "C".repeat(36), "github_pat_" + "D1_".repeat(12)];
  for (const s of secrets) {
    assert.ok(!redact(`token ${s} here`).includes(s)); assert.ok(!redact({ access_token: s }).includes(s)); assert.ok(!redact(`Authorization: Bearer ${s}`).includes(s));
    assert.ok(!new LibraryError("x", `failed with ${s}`).message.includes(s));
    log.info("got", s, { refresh_token: s }); log.error(new Error(`boom ${s}`));
  }
  const dump = JSON.stringify(log.history()); for (const s of secrets) assert.ok(!dump.includes(s));
  assert.ok(!redact('{"device_code":"abcdef0123456789"}').includes("abcdef0123456789"));
  assert.equal(redact("ordinary text about a goblin"), "ordinary text about a goblin");
});

test("source: credentials are read and written in auth.mjs only; no eval, no dynamic code", () => {
  const files = ["scripts/shared-library.mjs", ...fs.readdirSync(new URL("../module/", import.meta.url)).map((f) => `module/${f}`)];
  for (const f of files) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.ok(!/\beval\s*\(|new Function\s*\(|importScripts|document\.write/.test(src), `${f} must not run dynamic code`);
    if (f !== "module/auth.mjs") assert.ok(!/access_token|refresh_token/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")) || f === "module/log.mjs", `${f} must not handle tokens`);
    assert.ok(!/settings\.set\([^)]*token/i.test(src), `${f} must not put a token in a setting`);
  }
  const manifest = JSON.parse(fs.readFileSync(new URL("../module.json", import.meta.url)));
  assert.equal(manifest.id, MODULE_ID); assert.equal(manifest.relationships.systems[0].id, "trg-prime"); assert.ok(manifest.download.includes(`v${manifest.version}`));
  assert.ok(!manifest.relationships.requires, "no dependency on the core's internals or any sourcebook");
});
