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
  ["module/constants.mjs", '{ key: "formulas", label: "Shared Formulas"', '{ key: "formulas", label: "Formulas"', "a pack loses its Shared prefix"]
];
let caught = 0; const survivors = [];
for (const [file, find, replace, label] of MUTATIONS) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trgsl-mut-"));
  for (const d of ["module", "scripts", "tests", "lang"]) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  for (const f of ["module.json", "package.json"]) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  const target = path.join(dir, file); const src = fs.readFileSync(target, "utf8");
  if (!src.includes(find)) { survivors.push(`${label}: ANCHOR NOT FOUND in ${file}`); continue; }
  fs.writeFileSync(target, src.replace(find, replace));
  const tests = fs.readdirSync(path.join(dir, "tests")).filter((f) => f.endsWith(".test.mjs")).map((f) => path.join("tests", f));
  const run = spawnSync("node", ["--test", ...tests], { cwd: dir, encoding: "utf8" });
  if (run.status !== 0) caught += 1; else survivors.push(`${label}: SURVIVED`);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${caught} of ${MUTATIONS.length} mutations caught`); for (const s of survivors) console.log("  " + s);
process.exit(survivors.length ? 1 : 0);
