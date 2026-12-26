import test from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs";
import { DESTINATIONS, STATUSES, checklist, duplicatesOf, exportPackage, integrationProposal, packageNames, stageAllowed, statusOf } from "../module/promotion.mjs";
import { cleanFeedback, hasFeedback, REVIEW_STAGES } from "../module/publish.mjs";
import { can, judgePush, parsePath, PATHS } from "../module/roles.mjs";
import { installation, seeded } from "./fakes.mjs";

const weapon = (name = "Tidecutter") => ({ source: { _id: "worldItemAAAAAAAA", name, type: "weapon", system: { price: 20, group: "Sword", damageType: "slashing", traits: "Agile" }, flags: {} }, documentType: "Item", pack: "weapons", mode: "new", meta: { description: "A blade that cuts water." }, options: {} });
async function library() {
  const gh = seeded(); const a = installation(gh); const b = installation(gh, { login: "gm-b", name: "GM B" }); const v = installation(gh, { login: "gm-v", name: "Viewer", role: "viewer" });
  const out = await a.publisher.publish([weapon()]); return { gh, a, b, v, id: out.published[0].id, path: out.published[0].path };
}
const fb = (gh, id) => Object.entries(gh.files()).filter(([p]) => p.startsWith(`feedback/${id}/`)).map(([, t]) => JSON.parse(t));

test("every status the brief names exists, in order, and one status is shown for an entry", () => {
  assert.deepEqual(STATUSES, ["draft", "shared", "underReview", "playtesting", "approved", "candidate", "official", "deprecated", "archived"]);
  assert.deepEqual(REVIEW_STAGES, ["shared", "underReview", "playtesting", "approved", "candidate", "official"]);
  for (const d of ["Fiends & Fables", "Fiends & Fables II", "Relics & Wonders", "Eldritch Arts", "Echoes of Steel", "Inner Tempest", "Pillars of Faith", "Dreams & Shadows", "Codex"]) assert.ok(DESTINATIONS.includes(d), d);
  assert.equal(statusOf({ status: "published" }, null), "shared"); assert.equal(statusOf({ status: "published" }, { stage: "playtesting" }), "playtesting"); assert.equal(statusOf(null, null, { draft: true }), "draft");
  assert.equal(statusOf({ status: "deprecated" }, { stage: "approved" }), "deprecated", "the entry's own state wins"); assert.equal(statusOf({ status: "archived" }, { stage: "official" }), "archived"); assert.equal(statusOf({}, { stage: "nonsense" }), "shared");
});

test("feedback is stored apart from the mechanics, against the revision played, and the entry does not change", async () => {
  const { gh, a, b, id, path } = await library(); const before = gh.files()[path];
  const out = await b.publisher.addFeedback(id, { notes: "  Ran it against four level 3s.  ", balance: "Hits too hard", recommendedEL: "5", recommendation: "changes", junk: "ignored" });
  assert.equal(gh.files()[path], before, "the entry file is byte for byte the same"); assert.equal(JSON.parse(gh.files()["index.json"]).entries[id].revision, 1);
  const [rec] = fb(gh, id); assert.equal(rec.by, "gm-b"); assert.equal(rec.revision, 1); assert.equal(rec.status, "open"); assert.equal(rec.notes, "Ran it against four level 3s."); assert.equal(rec.recommendedEL, 5); assert.equal(rec.recommendation, "changes"); assert.ok(!("junk" in rec)); assert.ok(!("document" in rec));
  assert.equal(out.feedback.id, rec.id); assert.equal(parsePath(PATHS.feedback(id, rec.id)).kind, "feedback");
  await a.publisher.publish([{ ...weapon(), mode: "update", id, baseRevision: 1, source: { ...weapon().source, system: { ...weapon().source.system, price: 30 } } }]);
  await a.publisher.addFeedback(id, { notes: "Better at 30gp." });
  assert.deepEqual(fb(gh, id).map((f) => f.revision).sort(), [1, 2], "history is kept against each revision");
  await assert.rejects(b.publisher.addFeedback(id, { notes: "   " }), (e) => e.code === "feedback.empty"); await assert.rejects(b.publisher.addFeedback("AAAAAAAAAAAAAAAA", { notes: "x" }), (e) => e.code === "feedback.entry");
  assert.deepEqual(cleanFeedback({ recommendedEL: "abc", recommendation: "burn it" }), { notes: "", encounter: "", balance: "", issues: "", suggestions: "", automation: "", recommendedEL: null, recommendation: "none" });
  assert.equal(hasFeedback(cleanFeedback({})), false); assert.equal(hasFeedback(cleanFeedback({ recommendedEL: 0 })), true); assert.equal(cleanFeedback({ recommendedEL: 99 }).recommendedEL, null);
});

test("feedback: who may record, withdraw and review", async () => {
  const { gh, a, b, v, id } = await library();
  await assert.rejects(v.publisher.addFeedback(id, { notes: "x" }), (e) => e.code === "role.feedback");
  const { feedback } = await b.publisher.addFeedback(id, { notes: "Fine." });
  await assert.rejects(b.publisher.setFeedbackStatus(id, feedback.id, { status: "reviewed" }), (e) => e.code === "role.reviewFeedback");
  await assert.rejects(v.publisher.setFeedbackStatus(id, feedback.id, { status: "withdrawn" }), (e) => e.code === "feedback.notYours");
  await a.publisher.setFeedbackStatus(id, feedback.id, { status: "reviewed", note: "Agreed" });
  const [rec] = fb(gh, id); assert.equal(rec.status, "reviewed"); assert.equal(rec.reviewedBy, "gm-a"); assert.equal(rec.reviewNote, "Agreed"); assert.equal(rec.notes, "Fine.", "the feedback itself is kept");
  await assert.rejects(b.publisher.setFeedbackStatus(id, feedback.id, { status: "withdrawn" }), (e) => e.code === "role.reviewFeedback", "reviewed feedback is the administrator's");
  const second = (await b.publisher.addFeedback(id, { issues: "Typo" })).feedback; await b.publisher.setFeedbackStatus(id, second.id, { status: "withdrawn" });
  assert.equal(fb(gh, id).find((f) => f.id === second.id).status, "withdrawn"); assert.equal(fb(gh, id).length, 2, "withdrawn feedback is kept, not deleted");
  assert.equal(can("contributor", "feedback"), true); assert.equal(can("viewer", "feedback"), false); assert.equal(can("editor", "manageReview"), false); assert.equal(can("administrator", "manageReview"), true);
});

test("the guard: feedback and review files obey the same rules on GitHub", async () => {
  const { gh, a, b, id } = await library(); const snap = () => new Map(Object.entries(gh.files()));
  let before = snap(); const { feedback } = await b.publisher.addFeedback(id, { notes: "ok" }); let after = snap();
  assert.equal(judgePush({ actor: "gm-b", before, after }).ok, true); assert.equal(judgePush({ actor: "gm-v", before, after }).ok, false, "a Viewer may not record feedback"); assert.equal(judgePush({ actor: "gm-c", before, after }).ok, false, "nor may it be recorded in another's name");
  const forged = (change) => { const m = new Map(after); m.set(PATHS.feedback(id, feedback.id), JSON.stringify({ ...JSON.parse(after.get(PATHS.feedback(id, feedback.id))), ...change })); return m; };
  assert.equal(judgePush({ actor: "gm-b", before, after: forged({ by: "gm-a" }) }).ok, false, "a Contributor may not record feedback in someone else's name"); assert.equal(judgePush({ actor: "gm-b", before, after: forged({ status: "reviewed" }) }).ok, false, "nor record it as already reviewed");
  const path = PATHS.feedback(id, feedback.id); const edit = (change) => { const m = new Map(after); m.set(path, JSON.stringify({ ...JSON.parse(after.get(path)), ...change })); return m; };
  assert.equal(judgePush({ actor: "gm-b", before: after, after: edit({ notes: "edited" }) }).ok, true, "its author may change it"); assert.equal(judgePush({ actor: "gm-a", before: after, after: edit({ status: "reviewed", reviewedBy: "gm-a" }) }).ok, true);
  assert.equal(judgePush({ actor: "gm-b", before: after, after: edit({ status: "reviewed" }) }).ok, false); assert.equal(judgePush({ actor: "gm-b", before: after, after: edit({ by: "gm-a" }) }).ok, false); assert.equal(judgePush({ actor: "gm-b", before: after, after: edit({ revision: 7 }) }).ok, false);
  const gone = new Map(after); gone.delete(path); assert.equal(judgePush({ actor: "gm-b", before: after, after: gone }).ok, false, "only an Administrator deletes feedback"); assert.equal(judgePush({ actor: "gm-a", before: after, after: gone }).ok, true);
  before = snap(); await a.publisher.setReview(id, { stage: "playtesting", destination: "Relics & Wonders", note: "Start" }); after = snap();
  assert.equal(judgePush({ actor: "gm-a", before, after }).ok, true); assert.equal(judgePush({ actor: "gm-b", before, after }).ok, false, "only an Administrator changes a review status"); assert.equal(parsePath(PATHS.review(id)).kind, "review");
});

test("review status: administrators only, with a history, and the entry is not touched", async () => {
  const { gh, a, b, id, path } = await library(); const entryBefore = gh.files()[path];
  await assert.rejects(b.publisher.setReview(id, { stage: "underReview" }), (e) => e.code === "role.manageReview"); await assert.rejects(a.publisher.setReview(id, { stage: "published" }), (e) => e.code === "review.stage");
  await a.publisher.setReview(id, { stage: "underReview", destination: "Relics & Wonders", note: "Looks promising" });
  await a.publisher.setReview(id, { stage: "candidate", destination: "Relics & Wonders", permissions: { confirmed: true, note: "GM A, by email 26 Dec" }, packaged: true });
  const review = JSON.parse(gh.files()[PATHS.review(id)]); assert.equal(review.stage, "candidate"); assert.equal(review.destination, "Relics & Wonders"); assert.deepEqual(review.history.map((h) => h.stage), ["underReview", "candidate"]); assert.equal(review.history[0].note, "Looks promising");
  assert.equal(review.permissions.confirmed, true); assert.equal(review.packages.length, 1); assert.equal(review.packages[0].revision, 1); assert.equal(gh.files()[path], entryBefore);
  assert.ok(Object.keys(gh.files()).every((p) => !/^(modules|systems|packs)\//.test(p)), "nothing is written outside the library's own files");
});

const row = { id: "x", name: "Tidecutter", author: "gm-a", authorName: "GM A", owner: "gm-a", revision: 2, documentType: "Item", type: "weapon" };
const good = { row, review: { stage: "playtesting", destination: "Relics & Wonders", permissions: { confirmed: true, note: "by email" } }, validation: { status: "passed", open: 0 }, automation: { status: "verified", counts: { verified: 3, failed: 0, untested: 4 }, revision: 2 }, dependencies: [{ kind: "module", status: "installed", label: "TRG Prime" }], assets: [], duplicates: [], feedback: [{ status: "reviewed", recommendation: "approve", revision: 2 }], contributors: ["gm-a"] };
const state = (over, key) => checklist({ ...good, ...over }).items.find((i) => i.key === key).state;

test("the review checklist: ok, to decide, or blocked", () => {
  const c = checklist(good); assert.equal(c.ready, true); assert.equal(c.blocked, 0); assert.equal(c.attention, 0); assert.deepEqual(c.items.map((i) => i.key), ["destination", "permissions", "validation", "automation", "dependencies", "artwork", "duplicates", "feedback"]);
  assert.equal(state({ review: { stage: "shared" } }, "destination"), "attention"); assert.equal(state({ review: { stage: "shared" } }, "permissions"), "attention");
  assert.equal(state({ validation: null }, "validation"), "attention"); assert.equal(state({ validation: { status: "warning", open: 1 } }, "validation"), "attention"); assert.equal(state({ validation: { status: "error" } }, "validation"), "blocked"); assert.equal(state({ validation: { status: "information" } }, "validation"), "ok");
  assert.equal(state({ automation: null }, "automation"), "attention"); assert.equal(state({ automation: { status: "failed", counts: {} } }, "automation"), "blocked"); assert.equal(state({ automation: { status: "partial", counts: {} } }, "automation"), "attention");
  assert.match(checklist({ ...good, automation: { status: "verified", counts: {}, revision: 1 } }).items.find((i) => i.key === "automation").detail, /run on revision 1, the entry is now at 2/);
  assert.equal(state({ dependencies: [{ kind: "module", status: "missing", label: "Eldritch Arts" }] }, "dependencies"), "blocked"); assert.equal(state({ dependencies: [{ kind: "shared", status: "shared", label: "Tide Rune" }] }, "dependencies"), "attention");
  assert.equal(state({ assets: [{ name: "art.png", custom: true }] }, "artwork"), "attention"); assert.equal(state({ duplicates: [{ name: "Tidecutter", packLabel: "Weapons", sameType: true }] }, "duplicates"), "attention");
  assert.equal(state({ feedback: [] }, "feedback"), "ok"); assert.equal(state({ feedback: [{ status: "open", recommendation: "approve", revision: 2 }] }, "feedback"), "attention"); assert.equal(state({ feedback: [{ status: "reviewed", recommendation: "reject", revision: 2 }] }, "feedback"), "blocked");
  assert.equal(state({ feedback: [{ status: "withdrawn", recommendation: "reject", revision: 2 }] }, "feedback"), "ok", "withdrawn feedback does not count");
  const blocked = checklist({ ...good, validation: { status: "critical" } }); assert.equal(stageAllowed("approved", blocked).ok, false); assert.equal(stageAllowed("candidate", blocked).ok, false); assert.equal(stageAllowed("official", blocked).ok, false);
  assert.equal(stageAllowed("playtesting", blocked).ok, true, "it may stay under review while blocked"); assert.equal(stageAllowed("approved", checklist({ ...good, review: { stage: "shared" } })).ok, true, "things to decide do not block; they are the administrator's decision");
});

test("duplicates are found by name among official content of the same kind", () => {
  const official = [{ name: "Tidecutter", documentType: "Item", type: "weapon", pack: "trg-prime.weapons", packLabel: "Weapons", uuid: "u1" }, { name: "tide-cutter (Greater)", documentType: "Item", type: "gear", pack: "p", packLabel: "Wondrous", uuid: "u2" }, { name: "Tidecutter", documentType: "Actor", type: "npc", pack: "p", packLabel: "Creatures", uuid: "u3" }, { name: "Tidecutters", documentType: "Item", type: "weapon", pack: "p", packLabel: "Weapons", uuid: "u4" }];
  const d = duplicatesOf({ name: "  TIDECUTTER ", documentType: "Item", type: "weapon" }, official); assert.deepEqual(d.map((x) => x.uuid), ["u1"]); assert.equal(d[0].sameType, true);
  const d2 = duplicatesOf({ name: "Tide Cutter", documentType: "Item", type: "weapon" }, official); assert.deepEqual(d2.map((x) => [x.uuid, x.sameType]), [["u2", false]]);
  assert.deepEqual(duplicatesOf({ name: "", documentType: "Item" }, official), []); assert.deepEqual(duplicatesOf({ name: "Nothing Like It", documentType: "Item" }, official), []);
});

test("the export package and the integration proposal say what they are and change nothing official", async () => {
  const { gh, a, id } = await library(); const entry = await a.publisher.revision(id, null); const check = checklist({ ...good, row: { ...row, revision: 1 }, duplicates: [{ name: "Tidecutter", pack: "trg-prime.weapons", packLabel: "Weapons — TRG Prime", uuid: "Compendium.trg-prime.weapons.Item.AAAAAAAAAAAAAAAA", sameType: true }] });
  const args = { entry, review: good.review, check, feedback: [{ by: "gm-b", byName: "GM B", at: "2026-12-26T10:00:00Z", revision: 1, status: "reviewed", recommendation: "changes", recommendedEL: 5, notes: "Ran it.", balance: "Hits hard", reviewNote: "Agreed" }, { by: "gm-c", at: "x", revision: 1, status: "withdrawn", notes: "ignore me" }], duplicates: [{ name: "Tidecutter", pack: "trg-prime.weapons", packLabel: "Weapons — TRG Prime", uuid: "Compendium.trg-prime.weapons.Item.AAAAAAAAAAAAAAAA", sameType: true }], generated: "2026-12-26T12:00:00Z", facts: [{ label: "Price", value: "20" }] };
  const pkg = exportPackage(args); assert.equal(pkg.format, "trg-shared-export"); assert.match(pkg.notice, /Nothing has been changed in any official repository/); assert.equal(pkg.destination, "Relics & Wonders"); assert.deepEqual(pkg.document, entry.document); assert.equal(pkg.entry.checksum, entry.checksum);
  assert.equal(pkg.feedback.length, 1, "withdrawn feedback is left out"); assert.equal(pkg.duplicates[0].uuid, "Compendium.trg-prime.weapons.Item.AAAAAAAAAAAAAAAA"); assert.equal(pkg.review.checklist.length, 8); assert.deepEqual(pkg.credits, ["GM A"].filter(() => pkg.credits.includes("GM A")).concat(pkg.credits.filter((c) => c !== "GM A")));
  JSON.parse(JSON.stringify(pkg));
  const md = integrationProposal(args);
  for (const part of ["# Integration proposal: Tidecutter", "Nothing has been changed in any official repository", "Proposed for:** Relics & Wonders", "Permission to publish:** recorded", "## Review", "TO DECIDE", "## Possible duplicates in official content", "Compendium.trg-prime.weapons.Item.AAAAAAAAAAAAAAAA", "## Playtest feedback", "Recommended Effective Level:** 5", "Hits hard", "## Suggested integration steps", `do not reuse the shared ID \`${id}\``, "Price: 20"]) assert.ok(md.includes(part), part);
  assert.ok(!md.includes("ignore me")); assert.deepEqual(packageNames({ name: "Tidecutter, Greater!" }), { json: "tidecutter-greater-export-package.json", md: "tidecutter-greater-integration-proposal.md" });
  const none = integrationProposal({ ...args, review: null, feedback: [], duplicates: [], check: checklist({ ...good, review: null }) }); assert.ok(none.includes("Permission to publish:** NOT RECORDED")); assert.ok(none.includes("Proposed for:** not chosen"));
});

test("promotion never reaches an official repository: the code has no way to", () => {
  const pure = fs.readFileSync(new URL("../module/promotion.mjs", import.meta.url), "utf8"); assert.ok(!/\bgame\.|foundry\.|fetch\(|github/i.test(pure.replace(/\/\*[\s\S]*?\*\//g, "")), "promotion.mjs is pure");
  const win = fs.readFileSync(new URL("../module/review-window.mjs", import.meta.url), "utf8");
  assert.ok(!/\.createEmbeddedDocuments|importDocument|\.importFromCompendium|Compendium.*\.(create|update|delete)|configure\(\{ *locked: *false/.test(win), "the window writes to no compendium");
  for (const call of win.match(/services\(\)\.publisher\.\w+/g) ?? []) assert.ok(["services().publisher.addFeedback", "services().publisher.setFeedbackStatus", "services().publisher.setReview", "services().publisher.revision"].includes(call), call);
});
