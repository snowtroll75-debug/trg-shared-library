import test from "node:test"; import assert from "node:assert/strict";
import { dependentsOf, INDEX_PATH } from "../module/publish.mjs";
import { judgePush, PATHS } from "../module/roles.mjs";
import { threeWay, applyChoices } from "../module/diff.mjs";
import { goblin, png, installation, seeded } from "./fakes.mjs";

const ART = { "worlds/a/p.png": png(1) };
function npc(name = "Captain Veyra", id = "worldActorAAAAAA") { const g = goblin(); g._id = id; g.name = name; g.prototypeToken.name = name; g.img = "worlds/a/p.png"; g.system.resources.hp.max = 65; g.system.combat.attack.other = 12; g.system.combat.defence.base = 18; return g; }
const req = (source, over = {}) => ({ source, documentType: "Actor", pack: "npcs", mode: "new", meta: { notes: "" }, options: {}, ...over });
const files = (gh, commit = gh.head) => new Map(Object.entries(gh.files(commit)));
/** Run a library operation and ask the guard about the commit it made: the module must never make a change the guard would undo. */
async function guarded(gh, who, actor, op) {
  const before = files(gh); const out = await op(who.publisher);
  if (out.commit) { const verdict = judgePush({ actor, before, after: files(gh) }); assert.ok(verdict.ok, `the guard would revert this: ${JSON.stringify(verdict.violations)}`); }
  return out;
}
const entryOf = (gh, path) => JSON.parse(gh.files()[path]);
const refused = (promise, code) => assert.rejects(promise, (e) => { assert.equal(e.code, code, e.message); return true; });

test("an empty library: the first Gamesmaster to publish becomes its administrator", async () => {
  const gh = seeded({ bare: true }); const first = installation(gh, { login: "First-GM", files: ART });
  const out = await first.publisher.publish([req(npc())]);
  assert.equal(out.published.length, 1); const manifest = JSON.parse(gh.files()["manifest.json"]); assert.equal(manifest.created.by, "First-GM");
  assert.equal((await first.publisher.remote()).role, "administrator"); assert.equal((await installation(gh, { login: "second" }).publisher.remote()).role, "viewer");
});

test("roles are enforced: a Viewer receives but cannot publish; an administrator admits them; only administrators manage access", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", files: ART }); const v = installation(gh, { login: "newcomer", files: ART });
  await guarded(gh, a, "gm-a", (p) => p.publish([req(npc())]));
  const head = gh.head;
  await refused(v.publisher.publish([req(npc("Mine", "worldActorVVVVVV"))]), "role.publish"); assert.equal(gh.head, head, "nothing was written");
  assert.equal((await v.sync.run()).added.length, 1, "a Viewer still receives everything");
  await refused(b.publisher.setContributor({ login: "newcomer", role: "contributor" }), "role.manageContributors");
  await refused(v.publisher.setContributor({ login: "newcomer", role: "administrator" }), "role.manageContributors");
  await guarded(gh, a, "gm-a", (p) => p.setContributor({ login: "Newcomer", name: "New GM", role: "contributor" }));
  assert.equal(JSON.parse(gh.files()["contributors/newcomer.json"]).addedBy, "gm-a");
  assert.equal((await guarded(gh, v, "newcomer", (p) => p.publish([req(npc("Mine", "worldActorVVVVVV"))]))).published.length, 1);
  await refused(a.publisher.setContributor({ login: "gm-a", role: "editor" }), "role.lastAdmin"); await refused(a.publisher.setContributor({ login: "bad name!", role: "editor" }), "role.login"); await refused(a.publisher.setContributor({ login: "x", role: "god" }), "role.unknown");
  await guarded(gh, a, "gm-a", (p) => p.setContributor({ login: "gm-b", role: "administrator" }));
  assert.deepEqual(JSON.parse(gh.files()["manifest.json"]).administrators, ["gm-a", "gm-b"]);
  await guarded(gh, b, "gm-b", (p) => p.setContributor({ login: "gm-a", role: "editor" })); assert.equal((await a.publisher.remote()).role, "editor", "with two administrators one can step down");
  await guarded(gh, b, "gm-b", (p) => p.setContributor({ login: "newcomer", role: "contributor", active: false }));
  await refused(v.publisher.publish([req(npc("Again", "worldActorWWWWWW"))]), "role.publish");
});

test("ownership: a Contributor updates only their own entries; an Editor may update anyone's; ownership moves only by an Administrator", async () => {
  const gh = seeded({ roles: { ed: "editor", dave: "contributor" } }); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", files: ART }); const ed = installation(gh, { login: "ed", files: ART }); const dave = installation(gh, { login: "dave", files: ART });
  const source = npc(); const { published: [p] } = await guarded(gh, b, "gm-b", (x) => x.publish([req(source)]));
  source.system.resources.hp.max = 70;
  await refused(dave.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 1 })]), "publish.notOwner");
  const byEditor = await guarded(gh, ed, "ed", (x) => x.publish([req(source, { mode: "update", id: p.id, baseRevision: 1, meta: { notes: "Editorial fix." } })]));
  const e = entryOf(gh, p.path); assert.equal(e.revision, 2); assert.equal(e.owner, "gm-b", "the owner is unchanged by an editor's update"); assert.equal(e.author.login, "gm-b"); assert.equal(e.revisions[1].by, "ed"); assert.equal(byEditor.published[0].revision, 2);
  await refused(ed.publisher.transferOwnership(p.id, "dave"), "role.transferOwnership"); await refused(a.publisher.transferOwnership(p.id, "nobody"), "role.target");
  await guarded(gh, a, "gm-a", (x) => x.transferOwnership(p.id, "dave"));
  assert.equal(entryOf(gh, p.path).owner, "dave"); source.system.resources.hp.max = 71;
  await guarded(gh, dave, "dave", (x) => x.publish([req(source, { mode: "update", id: p.id, baseRevision: 3 })]));
  await refused(b.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 4 })]), "publish.notOwner");
});

test("revision history: every earlier revision is kept, can be fetched, and restoring makes a new revision", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const source = npc();
  const { published: [p] } = await guarded(gh, a, "gm-a", (x) => x.publish([req(source)]));
  source.system.resources.hp.max = 80; source.items.pop(); await guarded(gh, a, "gm-a", (x) => x.publish([req(source, { mode: "update", id: p.id, baseRevision: 1, meta: { notes: "Tougher, fewer toys.", bump: "minor" } })]));
  source.system.identity.languages = "Common"; await guarded(gh, a, "gm-a", (x) => x.publish([req(source, { mode: "update", id: p.id, baseRevision: 2, meta: { notes: "Speaks Common." } })]));
  const now = entryOf(gh, p.path); assert.deepEqual(now.revisions.map((r) => r.version), ["1.0.0", "1.1.0", "1.1.1"]);
  assert.equal(now.revisions[1].changes.removed.length, 1); assert.ok(now.revisions[1].changes.top.some((t) => /hp\.max: 65 → 80/.test(t)), "a change summary is kept with each revision");
  assert.ok(gh.files()[PATHS.snapshot(p.id, 1)] && gh.files()[PATHS.snapshot(p.id, 2)]);
  const one = await a.publisher.revision(p.id, 1); assert.equal(one.document.system.resources.hp.max, 65); assert.equal(one.document.items.length, 14); assert.equal((await a.publisher.revision(p.id, 3)).revision, 3);
  await refused(a.publisher.revision(p.id, 9), "history.missing"); await refused(a.publisher.restoreRevision(p.id, 3), "history.same");
  const restored = await guarded(gh, a, "gm-a", (x) => x.restoreRevision(p.id, 1));
  const after = entryOf(gh, p.path); assert.equal(restored.entry.revision, 4); assert.equal(after.document.system.resources.hp.max, 65); assert.equal(after.document.items.length, 14); assert.equal(after.checksum, one.checksum);
  assert.match(after.revisions[3].notes, /Restored revision 1/); assert.equal(after.revisions.length, 4, "restoration is a new, auditable revision; nothing is rewound");
  assert.equal(JSON.parse(gh.files()[PATHS.snapshot(p.id, 3)]).document.system.identity.languages, "Common");
  const b = installation(gh, { login: "gm-b" }); await b.sync.run(); assert.equal(b.packs.docs.get(p.id).system.resources.hp.max, 65);
  await refused(b.publisher.restoreRevision(p.id, 2), "role.restoreRevision");
});

test("conflict: two GMs start from 1.0.0; A publishes 1.1.0 first; B's change is stopped before anything is written, and shown side by side", async () => {
  const gh = seeded({ roles: { "gm-b": "editor" } }); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", files: ART });
  const mineA = npc(); const { published: [p] } = await a.publisher.publish([req(mineA)]);
  const mineB = npc(); // B's copy of 1.0.0
  mineA.system.resources.hp.max = 75; mineA.system.combat.defence.base = 19;
  await a.publisher.publish([req(mineA, { mode: "update", id: p.id, baseRevision: 1, meta: { bump: "minor" } })]);
  mineB.system.resources.hp.max = 70; mineB.system.combat.attack.other = 14;
  const head = gh.head; let conflict = null;
  await b.publisher.publish([req(mineB, { mode: "update", id: p.id, baseRevision: 1 })]).catch((e) => { conflict = e; });
  assert.equal(conflict?.code, "publish.conflict"); assert.equal(conflict.remoteRevision, 2); assert.equal(gh.head, head, "detected before committing");
  const original = (await b.publisher.revision(p.id, 1)).document; const remote = (await b.publisher.revision(p.id, 2)).document;
  const local = (await import("../module/serialise.mjs")).sanitise(mineB, { documentType: "Actor" }).document;
  const t = threeWay(original, local, remote); const cell = (label) => { const r = t.rows.find((x) => x.label === label); return `${r.text.base} / ${r.text.local} / ${r.text.remote}`; };
  assert.equal(cell("system.resources.hp.max"), "65 / 70 / 75"); assert.equal(cell("system.combat.attack.other"), "12 / 14 / 12"); assert.equal(cell("system.combat.defence.base"), "18 / 18 / 19");
  // Merge compatible changes, decide the one conflict, publish on top of the library's revision.
  const merged = applyChoices(mineB, { ...mineA }, t.rows, { [t.rows.find((x) => x.kind === "conflict").key]: "local" });
  assert.equal(merged.undecided.length, 0);
  const done = await guarded(gh, b, "gm-b", (x) => x.publish([req(merged.document, { mode: "update", id: p.id, baseRevision: 2, meta: { notes: "Merged with revision 2." } })]));
  const e = entryOf(gh, p.path); assert.equal(done.published[0].revision, 3);
  assert.deepEqual([e.document.system.resources.hp.max, e.document.system.combat.attack.other, e.document.system.combat.defence.base], [70, 14, 19]);
  // Retain local changes is explicit, and still keeps what it replaced.
  mineA.system.resources.hp.max = 99; await refused(a.publisher.publish([req(mineA, { mode: "update", id: p.id, baseRevision: 2 })]), "publish.conflict");
  await guarded(gh, a, "gm-a", (x) => x.publish([req(mineA, { mode: "update", id: p.id, baseRevision: 2, force: true, meta: { notes: "Kept my version over revision 3." } })]));
  assert.equal(entryOf(gh, p.path).revision, 4); assert.equal(JSON.parse(gh.files()[PATHS.snapshot(p.id, 3)]).document.system.resources.hp.max, 70, "the overwritten revision is still there");
});

test("proposals: a change to someone else's entry waits for its owner or an editor; the original is protected throughout", async () => {
  const gh = seeded({ roles: { ed: "editor", dave: "contributor" } }); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", files: ART }); const dave = installation(gh, { login: "dave", files: { ...ART, "worlds/d/new.png": png(7) } }); const ed = installation(gh, { login: "ed" }); const viewer = installation(gh, { login: "lurker", files: ART });
  const source = npc(); const { published: [p] } = await b.publisher.publish([req(source)]); const original = gh.files()[p.path];
  const theirs = npc(); theirs.system.resources.hp.max = 72; theirs.img = "worlds/d/new.png";
  await refused(viewer.publisher.propose(req(theirs, { id: p.id })), "role.propose");
  const made = await guarded(gh, dave, "dave", (x) => x.propose(req(theirs, { id: p.id, meta: { notes: "Seven more hit points and a better portrait." } })));
  assert.equal(gh.files()[p.path], original, "the entry is untouched by a proposal"); const pid = made.proposal.id;
  const stored = JSON.parse(gh.files()[PATHS.proposal(p.id, pid)]); assert.equal(stored.status, "pending"); assert.equal(stored.by, "dave"); assert.equal(stored.baseRevision, 1); assert.ok(stored.changes.fields >= 1);
  assert.equal((await b.publisher.remote()).proposals.length, 1);
  await refused(dave.publisher.decideProposal(p.id, pid, { decision: "approved" }), "role.decideProposal"); await refused(b.publisher.decideProposal(p.id, pid, { decision: "withdrawn" }), "role.withdrawProposal");
  await refused(dave.publisher.propose(req(npc(), { id: p.id })), "proposal.same");
  const ok = await guarded(gh, b, "gm-b", (x) => x.decideProposal(p.id, pid, { decision: "approved" }));
  const e = entryOf(gh, p.path); assert.equal(ok.entry.revision, 2); assert.equal(e.document.system.resources.hp.max, 72); assert.equal(e.owner, "gm-b"); assert.equal(e.author.login, "gm-b");
  assert.deepEqual([e.revisions[1].by, e.revisions[1].approvedBy], ["dave", "gm-b"], "credited to its author, approved by the owner"); assert.equal(e.assets.length, 1);
  assert.equal(JSON.parse(gh.files()[PATHS.proposal(p.id, pid)]).status, "approved"); assert.equal(gh.files()[PATHS.snapshot(p.id, 1)], original);
  await refused(b.publisher.decideProposal(p.id, pid, { decision: "rejected" }), "proposal.decided");
  // A second proposal goes stale when the entry moves on; an editor rejects it with a reason; a third is withdrawn by its author.
  theirs.system.resources.hp.max = 80; const second = await dave.publisher.propose(req(theirs, { id: p.id }));
  source.system.resources.hp.max = 73; source.img = "worlds/a/p.png"; await b.publisher.publish([req(source, { mode: "update", id: p.id, baseRevision: 2 })]);
  await refused(b.publisher.decideProposal(p.id, second.proposal.id, { decision: "approved" }), "proposal.outdated");
  await guarded(gh, ed, "ed", (x) => x.decideProposal(p.id, second.proposal.id, { decision: "rejected", reason: "Out of date; please resubmit." }));
  const rejected = JSON.parse(gh.files()[PATHS.proposal(p.id, second.proposal.id)]); assert.deepEqual([rejected.status, rejected.decidedBy, rejected.reason], ["rejected", "ed", "Out of date; please resubmit."]);
  const third = await dave.publisher.propose(req(theirs, { id: p.id })); await guarded(gh, dave, "dave", (x) => x.decideProposal(p.id, third.proposal.id, { decision: "withdrawn" }));
  assert.equal(entryOf(gh, p.path).document.system.resources.hp.max, 73); void a;
});

test("archive, restore, deprecate and permanent deletion", async () => {
  const gh = seeded({ roles: { ed: "editor", dave: "contributor" } }); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", files: ART }); const dave = installation(gh, { login: "dave", files: ART }); const other = installation(gh, { login: "gm-c" });
  const { published: [p] } = await b.publisher.publish([req(npc())]);
  const linked = npc("Squire", "worldActorSSSSSS"); linked.system.details.biography = `Serves @UUID[Compendium.world.shared-npcs.Actor.${p.id}]{the Captain}.`;
  const { published: [dep] } = await dave.publisher.publish([req(linked)]);
  const variant = await dave.publisher.publish([req(npc("Captain Veyra, Ashen", "worldActorTTTTTT"), { mode: "variant", parent: { id: p.id, revision: 1, version: "1.0.0" } })]);
  await other.sync.run(); assert.equal(other.packs.docs.size, 3);
  assert.deepEqual(dependentsOf(JSON.parse(gh.files()[INDEX_PATH]), p.id).map((d) => `${d.name}:${d.why}`).sort(), ["Captain Veyra, Ashen:variant", "Squire:link"], "dependent entries are known before removal");
  await refused(dave.publisher.archive(p.id), "role.archive"); await refused(b.publisher.deleteForever(p.id), "role.deleteForever");
  const archived = await guarded(gh, b, "gm-b", (x) => x.archive(p.id, { reason: "Superseded.", replacement: variant.published[0].id }));
  assert.equal(archived.dependents.length, 2); assert.ok(!gh.files()[p.path]); const kept = JSON.parse(gh.files()[PATHS.archived(p.id)]); assert.equal(kept.archived.by, "gm-b"); assert.equal(kept.document.system.resources.hp.max, 65);
  assert.equal(JSON.parse(gh.files()[INDEX_PATH]).entries[p.id].status, "archived");
  const s = await other.sync.run(); assert.equal(s.archived.length, 1); assert.equal(other.packs.docs.size, 3, "nothing is deleted locally unless the Gamesmaster has asked for that");
  await refused(b.publisher.publish([req(npc(), { mode: "update", id: p.id, baseRevision: 1 })]), "publish.gone"); await refused(dave.publisher.restoreArchived(p.id), "role.restoreArchived");
  const back = await guarded(gh, b, "gm-b", (x) => x.restoreArchived(p.id));
  assert.equal(back.entry.revision, 2); assert.ok(gh.files()[p.path] && !gh.files()[PATHS.archived(p.id)]); assert.match(entryOf(gh, p.path).revisions[1].notes, /Restored from the archive/); assert.equal(entryOf(gh, p.path).archived, undefined);
  assert.equal((await other.sync.run()).updated.length, 1);
  // Deprecation leaves the entry in place and names what replaces it.
  await refused(b.publisher.deprecate(p.id, { replacement: "NoSuchEntry00000" }), "publish.gone");
  await guarded(gh, b, "gm-b", (x) => x.deprecate(p.id, { replacement: variant.published[0].id, reason: "Use the Ashen version." }));
  let e = entryOf(gh, p.path); assert.deepEqual([e.meta.status, e.meta.replacement, e.revision], ["deprecated", variant.published[0].id, 3]); assert.equal(JSON.parse(gh.files()[INDEX_PATH]).entries[p.id].status, "deprecated");
  await other.sync.run(); assert.equal(other.packs.docs.get(p.id).flags["trg-shared-library"].entry.meta.status, "deprecated");
  await guarded(gh, b, "gm-b", (x) => x.deprecate(p.id, { undo: true })); e = entryOf(gh, p.path); assert.deepEqual([e.meta.status, e.meta.replacement], ["published", null]);
  // Permanent deletion: an administrator, and it takes the stored revisions with it. Artwork stays (other entries use it).
  const pictures = Object.keys(gh.files()).filter((f) => f.startsWith("assets/")).length;
  const gone = await guarded(gh, a, "gm-a", (x) => x.deleteForever(p.id));
  assert.equal(gone.deleted.name, "Captain Veyra"); assert.ok(!Object.keys(gh.files()).some((f) => f.includes(p.id) && !f.includes(dep.id)), "entry and stored revisions are gone");
  assert.equal(Object.keys(gh.files()).filter((f) => f.startsWith("assets/")).length, pictures); assert.equal(JSON.parse(gh.files()[INDEX_PATH]).entries[p.id], undefined);
  await refused(a.publisher.deleteForever(p.id), "publish.gone");
});

test("simultaneous library changes: an archive and a publication at the same moment both land", async () => {
  const gh = seeded(); const a = installation(gh, { files: ART }); const b = installation(gh, { login: "gm-b", files: ART });
  const { published: [p] } = await a.publisher.publish([req(npc())]);
  gh.onTree = async () => { await b.publisher.publish([req(npc("From B", "worldActorBBBBBB"))]); };
  const out = await a.publisher.archive(p.id);
  assert.equal(out.attempts, 2); const index = JSON.parse(gh.files()[INDEX_PATH]);
  assert.deepEqual(Object.values(index.entries).map((e) => `${e.name}:${e.status}`).sort(), ["Captain Veyra:archived", "From B:published"]);
});

test("the guard script itself, on a real git repository: a good push passes, a bad push is undone in a new commit and recorded", async () => {
  const { execFileSync, spawnSync } = await import("node:child_process"); const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trgsl-guard-")); const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" }).trim();
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  const commit = (msg) => { git("add", "-A"); git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", msg); return git("rev-parse", "HEAD"); };
  git("init", "-q", "-b", "main");
  for (const f of ["guard.mjs", "roles.mjs"]) write(`.github/scripts/${f}`, fs.readFileSync(new URL(`../data-repo-template/.github/scripts/${f}`, import.meta.url), "utf8"));
  const A = "AAAAAAAAAAAAAAAA"; const entry = (owner, rev) => JSON.stringify({ id: A, author: { login: "carol" }, owner, revision: rev, checksum: `c${rev}`, origin: { documentId: "w" } });
  write("manifest.json", JSON.stringify({ created: { by: "admin" } })); write("contributors/carol.json", JSON.stringify({ role: "contributor" })); write("contributors/dave.json", JSON.stringify({ role: "contributor" }));
  write(`actors/npcs/${A}.json`, entry("carol", 1)); write(`assets/tokens/${"a".repeat(64)}.png`, "PNG");
  const base = commit("base");
  const run = (before, after, actor) => spawnSync("node", [".github/scripts/guard.mjs"], { cwd: dir, encoding: "utf8", env: { ...process.env, BEFORE: before, AFTER: after, ACTOR: actor, GUARD_NO_PUSH: "1", GITHUB_STEP_SUMMARY: "" } });
  // The owner updates properly.
  fs.mkdirSync(path.join(dir, `archive/revisions/${A}`), { recursive: true }); fs.copyFileSync(path.join(dir, `actors/npcs/${A}.json`), path.join(dir, `archive/revisions/${A}/1.json`)); write(`actors/npcs/${A}.json`, entry("carol", 2));
  const good = commit("update"); const ok = run(base, good, "carol"); assert.equal(ok.status, 0, ok.stdout + ok.stderr); assert.match(ok.stdout, /within the library's rules/); assert.equal(git("rev-parse", "HEAD"), good);
  // Someone else overwrites the entry, deletes artwork and makes themselves an editor, by hand.
  write(`actors/npcs/${A}.json`, entry("dave", 3)); fs.rmSync(path.join(dir, `assets/tokens/${"a".repeat(64)}.png`)); write("contributors/dave.json", JSON.stringify({ role: "editor" })); write("extra.txt", "x");
  const bad = commit("hand edit"); const undone = run(good, bad, "dave");
  assert.equal(undone.status, 1); assert.match(undone.stdout, /was not allowed and has been undone/); assert.match(undone.stdout, /Only the owner, an Editor or an Administrator may update/);
  assert.notEqual(git("rev-parse", "HEAD"), bad); assert.equal(git("rev-parse", "HEAD~1"), bad, "the rejected commit stays in the history");
  assert.equal(fs.readFileSync(path.join(dir, `actors/npcs/${A}.json`), "utf8"), entry("carol", 2)); assert.ok(fs.existsSync(path.join(dir, `assets/tokens/${"a".repeat(64)}.png`))); assert.ok(!fs.existsSync(path.join(dir, "extra.txt")));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "contributors/dave.json"), "utf8")).role, "contributor");
  const records = fs.readdirSync(path.join(dir, "archive/guard")); assert.equal(records.length, 1); const record = JSON.parse(fs.readFileSync(path.join(dir, "archive/guard", records[0]), "utf8")); assert.equal(record.actor, "dave"); assert.equal(record.rejected, bad); assert.ok(record.violations.length >= 3);
  assert.equal(git("diff", "--name-only", good, "HEAD").split("\n").filter((f) => !f.startsWith("archive/guard/")).join(""), "", "apart from the record, the library is exactly as before the push");
  assert.equal(run(good, git("rev-parse", "HEAD"), "github-actions[bot]").status, 0); assert.equal(run("0".repeat(40), good, "x").status, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
