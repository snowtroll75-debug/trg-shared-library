import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { actionsFor, copyLinkFrom, linkOf, entryOf, isSharedPackDoc, ALL_ACTIONS } from "../module/links.mjs";
import { SETTINGS } from "../module/settings.mjs";

const M = "trg-shared-library"; const gm = { isGM: true, login: "gm-a" };
const doc = (flags = {}, pack = null) => ({ name: "X", pack, flags: { [M]: flags } });

test("menus: each action appears only where it applies", () => {
  assert.deepEqual(actionsFor(doc(), gm), ["publish", "dependencies", "validate", "automation"]);
  assert.deepEqual(actionsFor(doc({ link: { id: "a", role: "source", author: "gm-a" } }), gm), ["update", "updateLocal", "variant", "view", "compare", "dependencies", "validate", "automation", "history", "disconnect"]);
  const copy = actionsFor(doc({ link: { id: "a", role: "copy", author: "gm-b" } }), gm);
  assert.ok(!copy.includes("update") && copy.includes("variant") && copy.includes("propose") && copy.includes("updateLocal") && !copy.includes("publish"), "an imported copy of someone else's entry can be updated locally, become a variant or a proposal, never an update of the original");
  assert.ok(!actionsFor(doc({ link: { id: "a", role: "source", author: "gm-b" } }), gm).includes("update"));
  assert.ok(!actionsFor(doc({ link: { id: "a", role: "copy", author: "gm-a" } }), gm).includes("update"), "even a copy of your own entry is a copy: update from the document you published");
  assert.deepEqual(actionsFor(doc({ entry: { id: "a" } }, "world.shared-bestiary"), gm), ["import", "history", "dependencies", "favourite", "syncEntry"], "a shared compendium entry is read-only");
  assert.deepEqual(actionsFor(doc({}, "trg-prime.spells"), gm), ["publish", "dependencies", "validate", "automation"], "an ordinary compendium entry can be published");
  assert.deepEqual(actionsFor(doc(), { isGM: true, login: "v", canPublish: false }), ["dependencies", "validate", "automation"], "a viewer is offered nothing that uploads");
  assert.deepEqual(actionsFor(doc(), { isGM: false }), [], "players get no actions"); assert.deepEqual(actionsFor(null, gm), []);
  assert.equal(new Set(["publish", "update", "variant", "view", "compare", "dependencies", "validate", "history", "disconnect"].filter((a) => ALL_ACTIONS.includes(a))).size, 9, "the nine actions of the brief");
});

test("an imported document is an independent copy that only remembers its origin", () => {
  const entry = { id: "SharedGoblin0001", pack: "bestiary", revision: 3, version: "1.1.0", checksum: "c", author: "gm-b", blobSha: "x", path: "actors/creatures/SharedGoblin0001.json", revisions: [1, 2, 3], meta: {} };
  const link = copyLinkFrom(entry, "2026-12-24T10:00:00Z");
  assert.deepEqual(link, { id: "SharedGoblin0001", pack: "bestiary", revision: 3, version: "1.1.0", checksum: "c", author: "gm-b", role: "copy", at: "2026-12-24T10:00:00Z" });
  assert.equal(linkOf(doc({ link: null })), null); assert.equal(entryOf(doc({ entry: null })), null); assert.equal(linkOf({}), null);
  assert.ok(isSharedPackDoc({ pack: "world.shared-npcs" }) && !isSharedPackDoc({ pack: "world.custom-magic-items" }) && !isSharedPackDoc({ pack: null }));
});

test("text: every key used in code and templates has wording; state settings hold no content", () => {
  const lang = JSON.parse(fs.readFileSync(new URL("../lang/en.json", import.meta.url)));
  const dir = (d) => fs.readdirSync(new URL(`../${d}/`, import.meta.url)).map((f) => `${d}/${f}`);
  const keys = new Set();
  for (const f of [...dir("module"), ...dir("scripts"), ...dir("templates")]) {
    const src = fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    for (const m of src.matchAll(/TRGSL\.[A-Za-z0-9_.]+[A-Za-z0-9]/g)) keys.add(m[0]);
    const prefix = f.endsWith("actions.mjs") ? "TRGSL." : f.endsWith("dashboard.mjs") ? "TRGSL.dash." : f.endsWith("merge-window.mjs") ? "TRGSL.merge." : f.endsWith("validation-window.mjs") ? "TRGSL.validation." : f.endsWith("preview-window.mjs") ? "TRGSL.preview." : f.endsWith("automation-window.mjs") ? "TRGSL.automation." : f.endsWith("review-window.mjs") ? "TRGSL.review." : null;
    if (prefix) for (const m of src.matchAll(/\bL\("([A-Za-z0-9_.]+)"/g)) keys.add(`${prefix}${m[1]}`);
  }
  const prefixes = ["TRGSL.library.job", "TRGSL.library.kind", "TRGSL.library.state", "TRGSL.menu", "TRGSL.publish.bump", "TRGSL.publish.contents", "TRGSL.publish.mode", "TRGSL.publish.option", "TRGSL.setting", "TRGSL.status", "TRGSL.wizard.step", "TRGSL.bulk.mode", "TRGSL.dash", "TRGSL.merge", "TRGSL.role", "TRGSL.proposal.status", "TRGSL.proposal.notice", "TRGSL.dash.kind", "TRGSL.merge.kind", "TRGSL.validation", "TRGSL.validation.severity", "TRGSL.validation.area", "TRGSL.review", "TRGSL.review.stage", "TRGSL.review.state", "TRGSL.review.rec", "TRGSL.review.field", "TRGSL.review.hint", "TRGSL.review.fstatus", "TRGSL.automation", "TRGSL.automation.status", "TRGSL.automation.verdict", "TRGSL.automation.area", "TRGSL.preview", "TRGSL.preview.stat", "TRGSL.preview.act", "TRGSL.dash.badge", "TRGSL.dash.filter.kind", "TRGSL.dash.filter.sort", "TRGSL.dash.filter.status"];
  for (const s of ["passed", "information", "unverified", "warning", "error", "critical"]) assert.ok(lang[`TRGSL.validation.severity.${s}`], s);
  for (const a of ["structure", "automation", "references", "statistics", "codex", "publication"]) assert.ok(lang[`TRGSL.validation.area.${a}`], a);
  for (const group of ["area", "intro"]) for (const a of ["dashboard", "browse", "mine", "recent", "favourites", "updates", "pending", "proposals", "conflicts", "dependencies", "history", "contributors", "diagnostics", "settings"]) assert.ok(lang[`TRGSL.dash.${group}.${a}`], `${group}.${a}`);
  for (const label of ["Keep Remote Version", "Retain Local Changes", "Merge Compatible Changes", "Publish as Variant", "Submit Proposed Update", "Update Local Copy", "Import Local Copy", "Propose Update", "Browse Library", "My Contributions", "Recent Additions", "Pending Publications"]) assert.ok(Object.values(lang).includes(label), label);
  const missing = [...keys].filter((k) => !(k in lang) && !prefixes.includes(k)); assert.deepEqual(missing, []);
  for (const a of ALL_ACTIONS) assert.ok(lang[`TRGSL.menu.${a}`], a);
  for (const label of ["Publish to Shared Library", "Update Shared Entry", "Publish as Variant", "View Shared Version", "Compare with Shared Version", "Check Dependencies", "Validate Content", "View Version History", "Disconnect from Shared Entry"]) assert.ok(Object.values(lang).includes(label), label);
  for (const s of ["jobLock", "publishQueue", "syncHistory"]) { const def = SETTINGS.find((x) => x.key === s); assert.ok(def && def.scope === "world" && def.config === false, s); }
  const css = fs.readFileSync(new URL("../styles/shared-library.css", import.meta.url), "utf8");
  for (const rule of css.split("}").map((r) => r.split("{")[0].trim()).filter((r) => r && !r.startsWith("/*"))) for (const sel of rule.replace(/\/\*[\s\S]*?\*\//g, "").split(",")) assert.ok(/\.trgsl/.test(sel), `selector not scoped to the module: ${sel.trim()}`);
});

test("an item an actor carries can be published, but not overwritten from the library or test-driven", () => {
  const actor = { documentName: "Actor" };
  const carried = (flags = {}, extra = {}) => ({ documentName: "Item", parent: actor, pack: null, flags: { "trg-shared-library": flags }, ...extra });
  const gm = { isGM: true, login: "gm-a" };
  assert.deepEqual(actionsFor(carried(), gm), ["publish", "dependencies", "validate"]);
  assert.deepEqual(actionsFor(carried({ link: { id: "a", role: "source", author: "gm-a" } }), gm), ["update", "variant", "view", "compare", "dependencies", "validate", "history", "disconnect"]);
  assert.deepEqual(actionsFor(carried(), { isGM: false }), [], "players get no actions");
  assert.deepEqual(actionsFor(carried({}, { pack: "world.shared-bestiary" }), gm), [], "an item inside a shared creature is that creature's");
  assert.deepEqual(actionsFor({ documentName: "ActiveEffect", parent: actor, flags: {} }, gm), [], "nothing else that is embedded");
});
