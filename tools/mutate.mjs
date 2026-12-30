/** Proves the tests can fail: each mutation breaks one rule in a scratch copy and must be caught. */
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const MUTATIONS = [
  // --- 0.11.0: Shared PCs ---
  ["module/constants.mjs", 'repo: "actors/pcs", types: ["character"]', 'repo: "actors/pcs", types: ["character", "npc"]', "an NPC is offered Shared PCs"],
  ["module/constants.mjs", 'types: ["npc", "character", "companion", "familiar"]', 'types: ["npc", "companion", "familiar"]', "a character filed under NPCs before 0.11.0 is refused"],
  // --- 0.10.0: publish from a sheet ---
  ["module/serialise.mjs", 'if (documentType === "Item" && live.carried) takeOffCarrier(doc, report);', '', "an item is shared with its carrier's quantity and wear"],
  ["module/serialise.mjs", 'delete flags.grantedBy;', '', "a shared item says it was granted by a feature it does not have"],
  ["module/links.mjs", 'all.filter((key) => !NOT_CARRIED.includes(key))', 'all', "Update Local Copy is offered on a carried item"],
  ["module/links.mjs", 'if (doc?.parent && !isCarried(doc)) return [];', '', "an item inside a compendium's actor is offered"],
  // --- Regression: read-ahead during synchronisation ---
  ["module/sync.mjs", 'k < Math.min(jobs.length, i + READ_AHEAD)', 'k < jobs.length', "every entry is requested from GitHub at once"],
  ["module/sync.mjs", 'export const READ_AHEAD = 4;', 'export const READ_AHEAD = 1;', "entries are fetched one at a time again"],
  ["module/sync.mjs", 'if (got.error) throw got.error;', 'if (got.error) { result.ok = false; break; }', "one unreachable entry stops the whole synchronisation"],
  // --- Stage 4d: feedback and sourcebook review ---
  ["module/publish.mjs", 'this.#require(remote, "feedback");', '', "a Viewer may record feedback"],
  ["module/publish.mjs", 'this.#require(remote, "manageReview");', '', "anyone may change a review status"],
  ["module/publish.mjs", 'if (status === "reviewed" || old.status === "reviewed") this.#require(remote, "reviewFeedback");', '', "anyone may mark feedback reviewed"],
  ["module/publish.mjs", 'revision: row.revision, version: row.version, by: this.author.login, byName', 'revision: 1, version: row.version, by: this.author.login, byName', "feedback is not tied to the revision played"],
  ["module/roles.mjs", 'if (!atLeast(role, "contributor") || String(fb.by ?? "").toLowerCase() !== me || fb.status !== "open") bad(', 'if (false) bad(', "the guard lets anyone add feedback in any name"],
  ["module/roles.mjs", 'if (now === undefined) { if (!admin) bad(path, "Only an Administrator may delete feedback."); continue; }', 'if (now === undefined) continue;', "the guard lets anyone delete feedback"],
  ["module/promotion.mjs", 'if (row?.status === "archived") return "archived";', '', "an archived entry shows its review stage"],
  ["module/promotion.mjs", 'if (["approved", "candidate", "official"].includes(stage) && check.blocked)', 'if (false)', "a blocked entry can be approved"],
  ["module/promotion.mjs", 'validation.status === "critical" || validation.status === "error" ? "blocked"', 'false ? "blocked"', "a validation error does not block promotion"],
  ["module/promotion.mjs", 'official.filter((o) => o.documentType === entry.documentType && norm(o.name) === key)', 'official.filter((o) => norm(o.name) === key)', "duplicates are matched across kinds of document"],
  ["module/promotion.mjs", 'feedback: feedback.filter((f) => f.status !== "withdrawn").map(', 'feedback: feedback.map(', "withdrawn feedback goes into the export package"],
  // --- Stage 4c: automation verification ---
  ["module/automation.mjs", 'if (t.blocked) { out.push(untested(', 'if (false) { out.push(untested(', "a weakness stopped by another immunity is reported as failed"],
  ["module/automation.mjs", 'if (!observation || !String(observation).trim()) throw new Error("A test cannot be Verified without an observation.");', '', "Verified can be claimed with nothing seen"],
  ["module/automation.mjs", 'if (card && card.type === "attack" && n(card.total) !== null) return verified(', 'if (true) return verified(', "an attack is Verified without a card"],
  ["module/automation.mjs", 'if (error) return failed("rolls", title,', 'if (false) return failed("rolls", title,', "an error during a Strike is not a failure"],
  ["module/automation.mjs", 't.list === "immunities" ? t.hpLost === 0 : t.list === "resistances" ? t.hpLost < amount : t.hpLost > amount', 'true', "any hit point change verifies a defence"],
  ["module/automation.mjs", 'if (held && !heldAfterRemoval) return verified(', 'if (held) return verified(', "a condition that cannot be removed is Verified"],
  ["module/automation.mjs", 'if (changed.length) return verified("effects", title,', 'if (true) return verified("effects", title,', "an effect that changes nothing is Verified"],
  ["module/automation.mjs", 'const status = counts.failed ? "failed" :', 'const status = false ? "failed" :', "a failed test does not fail the verdict"],
  ["module/automation.mjs", 'counts.verified && !counts.partial ? "verified"', 'counts.verified ? "verified"', "half-seen results still give Verified"],
  ["module/automation.mjs", 'entry === k || new RegExp(', 'entry.startsWith(k) || new RegExp(', "cold iron is dealt as cold"],
  // --- Stage 4b: search and preview ---
  ["module/search.mjs", 'if (q.status !== "archived" && row.status === "archived") return false;', '', "archived entries appear in every search"],
  ["module/search.mjs", 'if (!words.every((w) => hay.includes(w))) return false;', 'if (!words.some((w) => hay.includes(w))) return false;', "any word matches instead of every word"],
  ["module/search.mjs", 'if (typeof value !== "number") return false; if (has(f.min) && value < Number(f.min)) return false;', 'if (has(f.min) && value < Number(f.min)) return false;', "an entry without the fact passes a range filter"],
  ["module/search.mjs", 'if (x === null) return 1; if (y === null) return -1;', '', "entries without a value are sorted among the rest"],
  ["module/search.mjs", 'const values = of.map((r) => r.facets[key]).filter(has); if (!values.length) continue;', 'const values = of.map((r) => r.facets[key]).filter(has);', "filters with no data are offered"],
  ["module/search.mjs", 'if (q.favourite && !favourites.has(row.id)) return false;', '', "the favourites filter does nothing"],
  ["module/facets.mjs", 'x && x !== "-" && x !== "–"', 'x', "a dash is recorded as a trait"],
  ["module/publish.mjs", ' facets: facetsOf(entry.documentType, entry.type, entry.document),', '', "facts are not recorded in the index"],
  // --- Stage 4a: mechanical validation ---
  ["module/validation.mjs", 'const ack = canAcknowledge(f) ? acks.get(f.id) ?? null : null;', 'const ack = acks.get(f.id) ?? null;', "a Critical finding can be marked as intended"],
  ["module/validation.mjs", 'usable: counts.critical === 0,', 'usable: true,', "unusable content is called usable"],
  ["module/validation.mjs", 'if (!ack && !f.standing && rank(f.severity) > rank(worst)) worst = f.severity;', 'if (!ack && rank(f.severity) > rank(worst)) worst = f.severity;', "the standing list of unchecked things decides every verdict"],
  ["module/validation.mjs", 'if (!summary.usable) return { allow: false, confirm: false, reason: "critical" };', '', "Critical content may be imported"],
  ["module/validation.mjs", 'else if (close(cx.storedDP, cx.calculatedDP) && !unresolved.length) add("codex", "dp", "passed",', 'else if (true) add("codex", "dp", "passed",', "any Design Point total passes"],
  ["module/validation.mjs", 'add("codex", "dp", unresolved.length ? "unverified" : "warning",', 'add("codex", "dp", "warning",', "an incomplete Codex total is compared as if complete"],
  ["module/validation.mjs", 'else if (!cx.available) add("codex", "available", "unverified",', 'else if (!cx.available) add("codex", "available", "passed",', "a missing Codex reads as a pass"],
  ["module/validation.mjs", 'const same = close(p.stored, p.calculated);', 'const same = true;', "recorded statistics always match"],
  ["module/validation.mjs", 'const text = [area, check, location, show(current), show(expected)].join("|");', 'const text = [area, check, location].join("|");', "a mark survives a change of the values"],
  ["module/validation.mjs", 'if (!m.known) add("structure", "embeddedType", "error",', 'if (false) add("structure", "embeddedType", "error",', "an unknown embedded type is not reported"],
  ["module/publish.mjs", 'built.entry.validation = (await this.validate(built.entry, request)) ?? null;', 'built.entry.validation = null;', "the validation hook is not called at publication"],
  ["module/publish.mjs", '&& canonical(ackIds(previous)) === canonical(ackIds(built.entry))) { unchanged.push', ') { unchanged.push', "a new mark is not worth publishing"],
  ["module/serialise.mjs", "  delete doc.tokens;\n", "", "a scene's tokens are shared"],
  ["module/serialise.mjs", "if (AUTOMATIC_BEHAVIOURS.includes(b?.type)) out.behaviours.push", "if (false) out.behaviours.push", "a region's script is shared"],
  ["module/serialise.mjs", "    delete doc.author;\n", "", "a macro keeps its world user"],
  ["module/serialise.mjs", 'if (documentType === "Macro" && path === "command") {', 'if (false) {', "a macro's code is rewritten"],
  ["module/serialise.mjs", "const ok = !s?.path || isBundled(s.path)", "const ok = true || isBundled(s.path)", "a sound with the author's own file is shared"],
  ["module/serialise.mjs", "note.entryId = null;", "", "a map note keeps its world journal"],
  ["module/schema.mjs", "if (Array.isArray(entry.document.tokens) && entry.document.tokens.length) fail", "if (false) fail", "a scene with tokens is accepted"],
  ["module/schema.mjs", "if (AUTOMATIC_BEHAVIOURS.includes(b?.type)) fail", "if (false) fail", "a self-running region is accepted"],
  ["module/schema.mjs", 'if ("author" in entry.document) fail', "if (false) fail", "a macro with a world user is accepted"],
  ["module/apply-plan.mjs", 'if (documentName === "Scene") current = sanitise(', 'if (false) current = sanitise(', "Update Local Copy removes a scene's aura regions"],
  ["module/apply-plan.mjs", 'const NEVER = ["_id", "_stats", "ownership", "folder", "sort", "flags", "author", "tokens", "behaviors"];', 'const NEVER = ["_id", "_stats", "ownership", "folder", "sort", "flags", "author", "behaviors"];', "tokens are patched"],
  ["module/roles.mjs", "|journals|tables|scenes|macros)", "|journals|tables)", "the guard does not know scenes and macros"],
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
  ["module/serialise.mjs", 'return Number.isFinite(live) && live > 0 ? live : r[key]?.max; };', 'return r[key]?.max; };', "a calculated maximum is ignored, so a caster is published with no power points"],
  ["module/serialise.mjs", "if (scope !== MODULE_ID && scope !== \"core\") report.droppedFlags.add(scope);\n    delete holder.flags[scope];", "", "other modules' data published"],
  ["module/schema.mjs", "if (sum !== entry.checksum) fail(", "if (false) fail(", "a damaged entry is accepted"],
  ["module/schema.mjs", "if (!where || where.id !== entry.id || where.pack !== entry.pack) fail(", "if (false) fail(", "an entry under the wrong file name is accepted"],
  ["module/schema.mjs", 'if (key === "ownership" || key === "folder") fail(', "if (false) fail(", "an entry carrying ownership is accepted"],
  ["module/assets.mjs", "if (!looksLikeImage(bytes, ext)) {", "if (false) {", "a non-picture is uploaded as artwork"],
  ["module/assets.mjs", "if (!existing.has(sha)) uploads.set(sha, { path, bytes });", "uploads.set(sha + ref.role, { path, bytes });", "artwork uploaded again though already in the library"],
  ["module/assets.mjs", 'if (c.kind === "module") { modules.add(c.package); continue; }', 'if (c.kind === "module") { continue; }', "sourcebook art no longer makes the sourcebook a requirement"],
  ["module/publish.mjs", "if (error.code !== \"github.conflict\") throw error;\n        lastError = error;", "throw error;", "a concurrent publication is not retried"],
  ["module/publish.mjs", "const list = this.list().filter((q) => q.uuid !== item.uuid);", "const list = this.list();", "the same document queued twice"],
  ["module/sync.mjs", "await validateEntry(entry, { path: job.path });", "", "downloads applied without validation"],
  ["module/sync.mjs", "if ((await sha256Hex(bytes)) !== asset.sha256) throw", "if (false) throw", "artwork stored without its checksum being checked"],
  ["module/sync.mjs", "else if (force || have.blobSha !== f.sha || have.incomplete || have.pack !== e.pack)", "else if (true)", "everything downloaded again every time"],
  ["module/sync.mjs", "if (!got.ok) return { ok: false, busy: true,", "if (false) return { ok: false, busy: true,", "two Gamesmaster clients synchronise at once"],
  ["module/sync.mjs", "(localDeletion ? plan.remove : plan.archived).push(", "plan.remove.push(", "archived entries deleted locally without the setting"],
  ["module/sync.mjs", "if (current?.owner && current.owner !== this.owner && this.now() - Number(current.at) < this.ttl) return", "if (current?.owner && current.owner !== this.owner) return", "a crashed client holds the lock for ever"],
  ["module/sync.mjs", "await this.lock.release().catch(() => {});", "", "the lock is kept after a run"],
  ["module/dependencies.mjs", "} else if (r.optional) rows.push({ ...r, label, status: STATUS.optional,", "} else if (true) rows.push({ ...r, label, status: STATUS.optional,", "a disabled sourcebook is not reported as missing"],
  ["module/links.mjs", 'const mine = link.role !== "copy" && ', "const mine = ", "an imported copy may overwrite the original entry"],
  ["module/links.mjs", "if (!isGM || !doc) return [];", "if (!doc) return [];", "players are offered library actions"],
  // --- Stage 3 ---
  ["module/publish.mjs", 'if (!can(remote.role, "updateEntry", { owner: (previous.owner ?? previous.author.login).toLowerCase() === remote.me })) throw', "if (false) throw", "anyone may overwrite another GM's entry"],
  ["module/publish.mjs", "if (!request.force && request.baseRevision != null && previous.revision !== request.baseRevision) {", "if (false) {", "a stale copy overwrites a newer revision"],
  ["module/publish.mjs", 'if (remote.entries.has(request.id) || remote.archived.has(request.id)) throw new LibraryError("publish.idTaken"', 'if (false) throw new LibraryError("publish.idTaken"', "a new entry may replace an existing ID"],
  ["module/publish.mjs", "if (was) { files.set(PATHS.snapshot(request.id, previous.revision), { path: PATHS.snapshot(request.id, previous.revision), text: was.text }); ", "if (was) { ", "an update does not keep the revision it replaces"],
  ["module/publish.mjs", 'this.#require(remote, request.mode === "variant" ? "variant" : "publish");', "", "a Viewer may publish"],
  ["module/publish.mjs", "if (was.entry.revision !== proposal.baseRevision) {", "if (false) {", "an outdated proposal overwrites newer work"],
  ["module/publish.mjs", 'if (String(proposal.by).toLowerCase() !== remote.me) throw new LibraryError("role.withdrawProposal"', 'if (false) throw new LibraryError("role.withdrawProposal"', "anyone may withdraw another GM's proposal"],
  ["module/publish.mjs", "if (wasAdmin && !willBeAdmin && admins.size === 1) throw", "if (false) throw", "the last administrator can be removed"],
  ["module/publish.mjs", 'this.#require(remote, "deleteForever");', "", "anyone may delete permanently"],
  ["module/publish.mjs", 'this.#require(remote, "manageContributors");', "", "anyone may change roles"],
  ["module/publish.mjs", 'this.#require(remote, "archive", was.entry);', "", "anyone may archive"],
  ["module/roles.mjs", 'if (role === "viewer") { for (const p of changed)', 'if (false) { for (const p of changed)', "guard: a Viewer's push is judged like a Contributor's"],
  ["module/roles.mjs", 'for (const [path, text] of before) { const p = parsePath(path); if (p.kind === "contributor")', 'for (const [path, text] of after) { const p = parsePath(path); if (p.kind === "contributor")', "guard: roles read from the push being judged"],
  ["module/roles.mjs", 'if (!(editor || ownerOf(old) === me)) bad(now.path, "Only the owner, an Editor or an Administrator may update this entry.");', "", "guard: anyone may update any entry"],
  ["module/roles.mjs", "if (after.get(PATHS.snapshot(id, old.revision)) !== was.text) bad(", "if (false) bad(", "guard: history may be dropped"],
  ["module/roles.mjs", 'if (kept === undefined) { if (!admin) bad(', "if (kept === undefined) { if (false) bad(", "guard: anyone may delete an entry"],
  ["module/roles.mjs", 'case "transferOwnership": case "deleteForever": case "manageContributors": case "manageReview": case "reviewFeedback": return role === "administrator";', 'case "transferOwnership": case "deleteForever": case "manageContributors": case "manageReview": case "reviewFeedback": return atLeast(role, "editor");', "an Editor has an Administrator's powers"],
  ["module/roles.mjs", 'if (!record || record.active === false || !ROLES.includes(record.role)) return "viewer";', 'if (!record || !ROLES.includes(record.role)) return "viewer";', "a deactivated contributor keeps their role"],
  ["module/roles.mjs", "if (entry.revision !== old.revision + 1) bad(", "if (false) bad(", "guard: revisions may be skipped or rewound"],
  ["module/diff.mjs", 'if (r.kind === "remote") return r.structural ? "undecided" : "remote";', 'if (r.kind === "remote") return "remote";', "structural changes merged silently"],
  ["module/diff.mjs", 'if (r.kind === "conflict") return "undecided";', 'if (r.kind === "conflict") return "remote";', "a conflict resolved silently"],
  ["module/diff.mjs", "for (const [k, row] of rows) if (isPlayState(row.label)) rows.delete(k);", "", "play state treated as a design change"],
  ["module/apply-plan.mjs", "if (scope === MODULE_ID || !isObject(target.flags[scope])) continue;", "if (!isObject(target.flags[scope])) continue;", "a local update may replace the document's link"],
  ["module/apply-plan.mjs", "if (isPlayState(path) && from && key in from) continue;", "", "a local update resets current hit points"],
  ["module/apply-plan.mjs", "if (remove) for (const key of Object.keys(from ?? {})) if (!(key in (to ?? {}))) out[key] = DELETE;", "", "stale automation flags survive a local update"]
];
let caught = 0; const survivors = [];
for (const [file, find, replace, label] of MUTATIONS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trgsl-mut-"));
  for (const d of ["module", "scripts", "tests", "lang", "styles", "templates", "data-repo-template"]) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  for (const f of ["module.json", "package.json"]) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  const target = path.join(dir, file); const src = fs.readFileSync(target, "utf8");
  if (!src.includes(find)) { survivors.push(`${label}: ANCHOR NOT FOUND in ${file}`); continue; }
  fs.writeFileSync(target, src.replace(find, replace));
  if (file === "module/roles.mjs") fs.copyFileSync(target, path.join(dir, "data-repo-template/.github/scripts/roles.mjs"));
  const tests = fs.readdirSync(path.join(dir, "tests")).filter((f) => f.endsWith(".test.mjs")).map((f) => path.join("tests", f));
  const run = spawnSync("node", ["--test", ...tests], { cwd: dir, encoding: "utf8", env: { ...process.env, TRGSL_FAST: "1" } });
  if (run.status !== 0) caught += 1; else survivors.push(`${label}: SURVIVED`);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${caught} of ${MUTATIONS.length} mutations caught`); for (const s of survivors) console.log("  " + s);
process.exit(survivors.length ? 1 : 0);
