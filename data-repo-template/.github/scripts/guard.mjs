/**
 * The library's guard. Runs in GitHub Actions on every push to the library branch.
 *
 * The Shared Library module refuses what a role may not do, but anyone with write access to this
 * repository could change files without the module. This script judges each push by the same rules
 * (`roles.mjs`, the module's own file) and, if the push broke them, puts the library back exactly
 * as it was before the push, in a new commit. Nothing is erased: the rejected push stays in the
 * history and a record of why is written to `archive/guard/`.
 *
 * It reads who pushed from GitHub (the authenticated account), never from commit author fields.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { judgePush } from "./roles.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const { BEFORE = "", AFTER = "", ACTOR = "", GUARD_NO_PUSH = "", GITHUB_STEP_SUMMARY = "" } = process.env;
const say = (text) => { console.log(text); if (GITHUB_STEP_SUMMARY) fs.appendFileSync(GITHUB_STEP_SUMMARY, `${text}\n`); };

/** path → text for every file at a commit. Artwork is represented by its blob hash: only "did it change" matters. */
function snapshot(commit) {
  const files = new Map();
  for (const line of git("ls-tree", "-r", "-z", commit).split("\0")) {
    if (!line) continue;
    const [meta, path] = line.split("\t"); const sha = meta.split(" ")[2];
    files.set(path, /\.(json|md|yml|mjs)$/.test(path) ? git("show", `${commit}:${path}`) : sha);
  }
  return files;
}

if (!AFTER || /^0+$/.test(AFTER)) { say("Branch deleted: nothing to judge."); process.exit(0); }
if (!BEFORE || /^0+$/.test(BEFORE)) { say("First push to this branch: nothing to compare with."); process.exit(0); }
if (ACTOR === "github-actions[bot]") { say("The guard's own commit."); process.exit(0); }

const verdict = judgePush({ actor: ACTOR, before: snapshot(BEFORE), after: snapshot(AFTER) });
if (verdict.ok) { say(`Push by ${ACTOR} (${verdict.role}) is within the library's rules.`); process.exit(0); }

say(`## Push by ${ACTOR} (${verdict.role}) was not allowed and has been undone`);
for (const v of verdict.violations) say(`- \`${v.path}\`: ${v.reason}`);

git("checkout", "--quiet", AFTER);
git("rm", "-r", "--quiet", "--cached", ".");
for (const entry of fs.readdirSync(".")) if (entry !== ".git") fs.rmSync(entry, { recursive: true, force: true });
git("checkout", BEFORE, "--", ".");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
fs.mkdirSync("archive/guard", { recursive: true });
fs.writeFileSync(`archive/guard/${stamp}.json`, `${JSON.stringify({ actor: ACTOR, role: verdict.role, rejected: AFTER, restored: BEFORE, date: new Date().toISOString(), violations: verdict.violations }, null, 1)}\n`);
git("add", "-A");
git("-c", "user.name=TRG Shared Library guard", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com", "commit", "--quiet", "-m", `Guard: undid a push by ${ACTOR} (${verdict.violations.length} rule${verdict.violations.length === 1 ? "" : "s"} broken)`);
if (!GUARD_NO_PUSH) {
  try { git("push", "origin", `HEAD:${process.env.BRANCH || "main"}`); }
  catch (error) { say("**The library changed again before the guard could undo this push. An administrator must review it by hand.**"); console.error(String(error.message).slice(0, 500)); process.exit(2); }
}
say("The library is back as it was before the push. The rejected commit remains in the history.");
process.exit(1);
