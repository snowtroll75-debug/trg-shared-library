/** Proves the tests can fail: each mutation breaks one rule in a scratch copy and must be caught. */
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const MUTATIONS = [
  ["module/github.mjs", "force: false", "force: true", "a branch may be force-moved"],
  ["module/github.mjs", 'if (cached) headers["If-None-Match"] = cached.etag;', "", "conditional requests dropped"],
  ["module/github.mjs", "this.onUnauthorised();", "", "a revoked token is kept"],
  ["module/github.mjs", "if (response.status >= 500 && attempt < MAX_RETRIES)", "if (response.status >= 500)", "unbounded retries"],
  ["module/github.mjs", 'if (!repo.private) throw', "if (false) throw", "a public repository is accepted"],
  ["module/auth.mjs", "interval += 5000;", "", "slow_down ignored"],
  ["module/auth.mjs", "record = this.store.read();\n      if (!record?.access_token) return null;\n      if (fresh(record)) return record.access_token;", "", "refresh token used twice"],
  ["module/auth.mjs", 'if (data.error === "bad_refresh_token" || data.error === "invalid_grant") this.store.clear();', "", "a dead session is kept"],
  ["module/auth.mjs", "if (!/^(ghp_|github_pat_|gho_|ghu_)[A-Za-z0-9_]{20,}$/.test(value)) {", "if (false) {", "any text accepted as a token"],
  ["module/auth.mjs", "state, kind: record.kind,", "state, kind: record.kind, token: record.access_token,", "session description leaks the token"],
  ["module/log.mjs", 'text = text.replace(SECRET_PATTERNS[0], "[hidden]").replace(SECRET_PATTERNS[1], "[hidden]");', "", "tokens not masked"],
  ["module/packs.mjs", "else if (found.type !== spec.type) mismatched.push({ spec, actual: found.type });", "", "a wrong-type pack is treated as present"],
  ["module/settings.mjs", 'config: s.config && (!s.gmOnly || isGM)', "config: s.config", "players see GM client settings"],
  ["module/settings.mjs", '{ key: "autoPublish", scope: "world", type: "Boolean", default: false', '{ key: "autoPublish", scope: "world", type: "Boolean", default: true', "automatic publishing on by default"],
  ["module/compat.mjs", "if (systemId !== SYSTEM_ID)", "if (false)", "any system accepted"],
  ["module/constants.mjs", '{ key: "formulas", label: "Shared Formulas"', '{ key: "formulas", label: "Formulas"', "a pack loses its Shared prefix"],
  // --- Stage 2 ---
  ["module/serialise.mjs", "delete holder.ownership; delete holder.folder; delete holder.sort;", "delete holder.sort;", "ownership and folders are published"],
  ["module/serialise.mjs", "delete doc._id;", "", "the world ID is published as the document's ID"],
  ["module/serialise.mjs", 'if (gmNotes) report.privateKept.push(path); else { setPath(doc, path, ""); report.privateFields.push(path); }', "report.privateKept.push(path);", "GM notes always published"],
  ["module/serialise.mjs", "if (isTemporaryEffect(e)) report.removedEffects.push({ name: e.name ?? \"(effect)\", on: where }); else kept.push(e);", "kept.push(e);", "temporary conditions published"],
  ["module/serialise.mjs", 'const stripped = text.replace(SCRIPT_RE, "").replace(HANDLER_RE, "").replace(/javascript:/gi, "");', "const stripped = text;", "scripts published"],
  ["module/serialise.mjs", 'if (r.hp) { set("system.resources.hp.value", r.hp.max, "Hit points");', 'if (r.hp) { set("system.resources.hp.max", r.hp.value, "Hit points");', "restoring lowers the maximum instead"],
  ["module/serialise.mjs", "if (scope !== MODULE_ID && scope !== \"core\") report.droppedFlags.add(scope);\n    delete holder.flags[scope];", "", "other modules' data published"],
  ["module/schema.mjs", "if (sum !== entry.checksum) fail(", "if (false) fail(", "a damaged entry is accepted"],
  ["module/schema.mjs", "if (!where || where.id !== entry.id || where.pack !== entry.pack) fail(", "if (false) fail(", "an entry under the wrong file name is accepted"],
  ["module/schema.mjs", 'if (key === "ownership" || key === "folder") fail(', "if (false) fail(", "an entry carrying ownership is accepted"],
  ["module/assets.mjs", "if (!looksLikeImage(bytes, ext)) {", "if (false) {", "a non-picture is uploaded as artwork"],
  ["module/assets.mjs", "if (!existing.has(sha)) uploads.set(sha, { path, bytes });", "uploads.set(sha + ref.role, { path, bytes });", "artwork uploaded again though already in the library"],
  ["module/assets.mjs", 'if (c.kind === "module") { modules.add(c.package); continue; }', 'if (c.kind === "module") { continue; }', "sourcebook art no longer makes the sourcebook a requirement"],
  ["module/publish.mjs", "if ((previous.owner ?? previous.author.login) !== this.author.login) throw", "if (false) throw", "anyone may overwrite another GM's entry"],
  ["module/publish.mjs", "if (request.baseRevision != null && previous.revision !== request.baseRevision) {", "if (false) {", "a stale copy overwrites a newer revision"],
  ["module/publish.mjs", "if (error.code !== \"github.conflict\") throw error;\n        lastError = error;", "throw error;", "a concurrent publication is not retried"],
  ["module/publish.mjs", "} else if (where) throw new LibraryError(\"publish.idTaken\"", "} else if (false) throw new LibraryError(\"publish.idTaken\"", "a new entry may replace an existing ID"],
  ["module/publish.mjs", "const list = this.list().filter((q) => q.uuid !== item.uuid);", "const list = this.list();", "the same document queued twice"],
  ["module/sync.mjs", "await validateEntry(entry, { path: job.path });", "", "downloads applied without validation"],
  ["module/sync.mjs", "if ((await sha256Hex(bytes)) !== asset.sha256) throw", "if (false) throw", "artwork stored without its checksum being checked"],
  ["module/sync.mjs", "else if (have.blobSha !== f.sha || have.incomplete || have.pack !== e.pack)", "else if (true)", "everything downloaded again every time"],
  ["module/sync.mjs", "if (!got.ok) return { ok: false, busy: true,", "if (false) return { ok: false, busy: true,", "two Gamesmaster clients synchronise at once"],
  ["module/sync.mjs", "(localDeletion ? plan.remove : plan.archived).push(", "plan.remove.push(", "archived entries deleted locally without the setting"],
  ["module/sync.mjs", "if (current?.owner && current.owner !== this.owner && this.now() - Number(current.at) < this.ttl) return", "if (current?.owner && current.owner !== this.owner) return", "a crashed client holds the lock for ever"],
  ["module/sync.mjs", "await this.lock.release().catch(() => {});", "", "the lock is kept after a run"],
  ["module/dependencies.mjs", "} else if (r.optional) rows.push({ ...r, label, status: STATUS.optional,", "} else if (true) rows.push({ ...r, label, status: STATUS.optional,", "a disabled sourcebook is not reported as missing"],
  ["module/links.mjs", 'const mine = link.role !== "copy" && ', "const mine = ", "an imported copy may overwrite the original entry"],
  ["module/links.mjs", "if (!isGM || !doc) return [];", "if (!doc) return [];", "players are offered library actions"]
];
let caught = 0; const survivors = [];
for (const [file, find, replace, label] of MUTATIONS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trgsl-mut-"));
  for (const d of ["module", "scripts", "tests", "lang", "styles", "templates"]) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  for (const f of ["module.json", "package.json"]) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  const target = path.join(dir, file); const src = fs.readFileSync(target, "utf8");
  if (!src.includes(find)) { survivors.push(`${label}: ANCHOR NOT FOUND in ${file}`); continue; }
  fs.writeFileSync(target, src.replace(find, replace));
  const tests = fs.readdirSync(path.join(dir, "tests")).filter((f) => f.endsWith(".test.mjs")).map((f) => path.join("tests", f));
  const run = spawnSync("node", ["--test", ...tests], { cwd: dir, encoding: "utf8", env: { ...process.env, TRGSL_FAST: "1" } });
  if (run.status !== 0) caught += 1; else survivors.push(`${label}: SURVIVED`);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${caught} of ${MUTATIONS.length} mutations caught`); for (const s of survivors) console.log("  " + s);
process.exit(survivors.length ? 1 : 0);
