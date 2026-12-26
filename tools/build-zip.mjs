/** Builds the installable zip: the module's runtime files only, with trg-shared-library/ as the top folder. */
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const INCLUDE = ["module.json", "README.md", "CHANGELOG.md", "scripts", "module", "templates", "styles", "lang", "docs"];
const stage = fs.mkdtempSync(path.join(os.tmpdir(), "trgsl-zip-")); const top = path.join(stage, "trg-shared-library"); fs.mkdirSync(top);
for (const entry of INCLUDE) fs.cpSync(path.join(root, entry), path.join(top, entry), { recursive: true });
const out = path.join(root, "trg-shared-library.zip"); fs.rmSync(out, { force: true });
execFileSync("zip", ["-q", "-r", "-X", out, "trg-shared-library"], { cwd: stage });
fs.rmSync(stage, { recursive: true, force: true });
console.log(`built ${out} (${fs.statSync(out).size} bytes)`);
