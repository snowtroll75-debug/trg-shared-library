/**
 * Preparing a shared entry for an official TRG Prime sourcebook: its status on the way, the review an administrator
 * makes, the duplicate check, and the two things handed over at the end: an export package and a written
 * integration proposal.
 *
 * Nothing here, or anywhere in this module, writes to an official sourcebook's repository, module or compendium.
 * The package and the proposal are files for a person to review and integrate by hand, under a separate authorisation.
 *
 * Pure.
 */
export const DESTINATIONS = Object.freeze(["Fiends & Fables", "Fiends & Fables II", "Relics & Wonders", "Eldritch Arts", "Echoes of Steel", "Inner Tempest", "Pillars of Faith", "Dreams & Shadows", "Codex"]);
/** Every status the library shows for an entry, in the order of its life. Draft is a world document not yet published; the last two come from the entry itself. */
export const STATUSES = Object.freeze(["draft", "shared", "underReview", "playtesting", "approved", "candidate", "official", "deprecated", "archived"]);

/** The one status to show for an entry: archived and deprecated come from the entry; otherwise its review stage; otherwise Shared. */
export function statusOf(row, review = null, { draft = false } = {}) {
  if (draft && !row) return "draft";
  if (row?.status === "archived") return "archived";
  if (row?.status === "deprecated") return "deprecated";
  return review?.stage && STATUSES.includes(review.stage) ? review.stage : "shared";
}

const norm = (name) => String(name ?? "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
/**
 * Official content with the same name as the candidate. A match is a prompt for a person to look, not a verdict:
 * the same name may be a coincidence, and a different name may hide the same thing.
 * @param {{name:string, documentType:string, type?:string}} entry
 * @param {{name:string, documentType:string, type?:string, pack:string, packLabel:string, uuid:string}[]} official
 */
export function duplicatesOf(entry, official) {
  const key = norm(entry.name); if (!key) return [];
  return official.filter((o) => o.documentType === entry.documentType && norm(o.name) === key).map((o) => ({ ...o, sameType: !entry.type || !o.type || o.type === entry.type }));
}

/**
 * The review checklist. Each line is ok, attention (a person must decide) or blocked (do not promote as it stands).
 * @returns {{items: object[], ready: boolean, blocked: number, attention: number}}
 */
export function checklist({ row, review, validation, automation, dependencies = [], assets = [], duplicates = [], feedback = [], contributors = [] }) {
  const items = []; const add = (key, state, title, detail = "") => items.push({ key, state, title, detail });
  add("destination", review?.destination ? "ok" : "attention", review?.destination ? `Destination: ${review.destination}` : "No destination sourcebook chosen");
  const author = row.authorName ?? row.author; const owner = row.owner && row.owner !== row.author ? `; owner ${row.owner}` : "";
  const others = contributors.filter((c) => c && c !== row.author && c !== row.owner);
  add("permissions", review?.permissions?.confirmed ? "ok" : "attention", review?.permissions?.confirmed ? `Contributors' permission recorded: ${review.permissions.note || "confirmed"}` : "Permission to use this in a sourcebook has not been recorded", `Author ${author}${owner}${others.length ? `; revised by ${others.join(", ")}` : ""}. An administrator records that each has agreed.`);
  if (!validation) add("validation", "attention", "Validation has not been run on this PC");
  else add("validation", validation.status === "critical" || validation.status === "error" ? "blocked" : validation.status === "warning" || validation.status === "unverified" ? "attention" : "ok", `Validation: ${validation.status}`, validation.open ? `${validation.open} finding(s) not marked as intended.` : "");
  if (!automation) add("automation", "attention", "Automation tests have not been run on this PC");
  else add("automation", automation.status === "failed" ? "blocked" : automation.status === "verified" ? "ok" : "attention", `Automation tests: ${automation.status}`, `${automation.counts?.verified ?? 0} verified, ${automation.counts?.failed ?? 0} failed, ${automation.counts?.untested ?? 0} untested${automation.revision && automation.revision !== row.revision ? `; run on revision ${automation.revision}, the entry is now at ${row.revision}` : ""}.`);
  const missing = dependencies.filter((d) => d.status === "missing" || d.status === "unresolved" || d.status === "incompatible"); const shared = dependencies.filter((d) => d.kind === "shared");
  add("dependencies", missing.length ? "blocked" : shared.length ? "attention" : "ok", missing.length ? `${missing.length} dependency(ies) not satisfied` : shared.length ? `Depends on ${shared.length} other shared entry(ies), which must be promoted with it` : "Dependencies are all official content or none", [...missing, ...shared].map((d) => d.label).join(", "));
  const own = assets.filter((a) => a.custom);
  add("artwork", own.length ? "attention" : "ok", own.length ? `${own.length} picture(s) uploaded by a contributor: the right to publish them must be confirmed` : "No contributor artwork", own.map((a) => a.name).join(", "));
  add("duplicates", duplicates.length ? "attention" : "ok", duplicates.length ? `${duplicates.length} official document(s) with the same name` : "No official document has this name", duplicates.map((d) => `${d.name} (${d.packLabel})${d.sameType ? "" : " — a different kind"}`).join("; "));
  const open = feedback.filter((f) => f.status === "open"); const reject = feedback.filter((f) => f.status !== "withdrawn" && f.recommendation === "reject").length; const stale = feedback.filter((f) => f.status !== "withdrawn" && f.revision !== row.revision).length;
  add("feedback", reject ? "blocked" : open.length ? "attention" : "ok", !feedback.length ? "No playtest feedback recorded" : reject ? `${reject} playtester(s) recommend rejecting it` : open.length ? `${open.length} feedback record(s) not yet reviewed` : `${feedback.length} feedback record(s), all reviewed`, stale ? `${stale} were written about an earlier revision.` : "");
  const blocked = items.filter((i) => i.state === "blocked").length; const attention = items.filter((i) => i.state === "attention").length;
  return { items, blocked, attention, ready: blocked === 0 && attention === 0 };
}

/** May the entry be given this stage? An administrator may set any stage, but Approved and beyond are refused while something is blocked. */
export function stageAllowed(stage, check) {
  if (["approved", "candidate", "official"].includes(stage) && check.blocked) return { ok: false, reason: `${check.blocked} item(s) in the review block this: fix them, or keep the entry under review.` };
  return { ok: true, reason: "" };
}

const slug = (name) => String(name ?? "entry").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "entry";

/**
 * The export package: one JSON file a developer can read and import by hand. It holds the document exactly as shared
 * (artwork as library references, listed separately), where it came from, and the review that led here.
 */
export function exportPackage({ entry, review, check, feedback = [], duplicates = [], generated }) {
  return {
    format: "trg-shared-export", schemaVersion: 1, generated,
    notice: "Prepared for review. Nothing has been changed in any official repository, module or compendium. Integration needs separate authorisation and is done by hand.",
    destination: review?.destination ?? "", stage: review?.stage ?? "shared",
    entry: { id: entry.id, name: entry.name, documentType: entry.documentType, type: entry.type, pack: entry.pack, version: entry.version, revision: entry.revision, checksum: entry.checksum, author: entry.author, owner: entry.owner ?? entry.author?.login, created: entry.created, updated: entry.updated, meta: entry.meta ?? {}, requires: entry.requires ?? [], dependencies: entry.dependencies ?? [], validation: entry.validation ?? null },
    credits: [...new Set([entry.author?.name ?? entry.author?.login, ...(entry.revisions ?? []).map((r) => r.by)].filter(Boolean))],
    permissions: review?.permissions ?? { confirmed: false, note: "" },
    review: { checklist: check.items, blocked: check.blocked, attention: check.attention, history: review?.history ?? [] },
    duplicates: duplicates.map((d) => ({ name: d.name, pack: d.pack, uuid: d.uuid, sameType: d.sameType })),
    feedback: feedback.filter((f) => f.status !== "withdrawn").map((f) => ({ by: f.by, at: f.at, revision: f.revision, status: f.status, recommendation: f.recommendation, recommendedEL: f.recommendedEL, notes: f.notes, encounter: f.encounter, balance: f.balance, issues: f.issues, suggestions: f.suggestions, automation: f.automation, reviewNote: f.reviewNote ?? "" })),
    assets: (entry.assets ?? []).map((a) => ({ sha256: a.sha256, path: a.path, bytes: a.bytes ?? null, role: a.role ?? null })),
    document: entry.document
  };
}

/** The integration proposal: a document for the person who will decide and do the integration. Markdown. */
export function integrationProposal({ entry, review, check, feedback = [], duplicates = [], generated, facts = [] }) {
  const mark = { ok: "OK", attention: "TO DECIDE", blocked: "BLOCKED" }; const live = feedback.filter((f) => f.status !== "withdrawn");
  const lines = [
    `# Integration proposal: ${entry.name}`, "",
    `Prepared ${String(generated).slice(0, 10)} from the TRG Prime Shared Library. **Nothing has been changed in any official repository, module or compendium.** This is a proposal for review; integration needs separate authorisation and is done by hand.`, "",
    "## What it is", "",
    `- **Name:** ${entry.name}`, `- **Kind:** ${entry.documentType}${entry.type && entry.type !== entry.documentType ? ` (${entry.type})` : ""}`, `- **Proposed for:** ${review?.destination || "not chosen"}`, `- **Library status:** ${review?.stage ?? "shared"}`,
    `- **Version:** ${entry.version}, revision ${entry.revision}, checksum \`${String(entry.checksum ?? "").slice(0, 16)}\``, `- **Author:** ${entry.author?.name ?? entry.author?.login} (${entry.author?.login})`,
    `- **Others who revised it:** ${[...new Set((entry.revisions ?? []).map((r) => r.by).filter((b) => b && b !== entry.author?.login))].join(", ") || "none"}`,
    `- **Permission to publish:** ${review?.permissions?.confirmed ? `recorded — ${review.permissions.note || "confirmed"}` : "NOT RECORDED"}`,
    ...(entry.meta?.description ? [`- **Description:** ${entry.meta.description}`] : []), ...(facts.length ? ["", "## Key facts", "", ...facts.map((f) => `- ${f.label}: ${f.value}`)] : []), "",
    "## Review", "", "| | Item | Detail |", "|---|---|---|", ...check.items.map((i) => `| ${mark[i.state]} | ${i.title} | ${String(i.detail ?? "").replace(/\|/g, "/")} |`), "",
    check.blocked ? `**${check.blocked} item(s) block promotion as it stands.**` : check.attention ? `**${check.attention} item(s) need a decision.**` : "**Nothing outstanding in the review.**", "",
    "## Requirements and dependencies", "", ...((entry.requires ?? []).length ? entry.requires.map((r) => `- Requires ${r.title ?? r.id}${r.version ? ` ${r.version}` : ""}${r.optional ? " (optional)" : ""}`) : ["- None recorded."]),
    ...((entry.dependencies ?? []).filter((d) => d.kind === "shared").map((d) => `- Depends on shared entry ${d.name ?? d.id} (${d.id}) — promote together.`)), "",
    "## Possible duplicates in official content", "", ...(duplicates.length ? duplicates.map((d) => `- ${d.name} — ${d.packLabel} (\`${d.uuid}\`)${d.sameType ? "" : " — a different kind of document"}`) : ["- None found by name. A name check cannot find the same thing under another name."]), "",
    "## Artwork", "", ...((entry.assets ?? []).length ? entry.assets.map((a) => `- \`${a.path}\`${a.role ? ` (${a.role})` : ""} — uploaded by a contributor; confirm the right to publish it.`) : ["- No contributor artwork."]), "",
    "## Playtest feedback", "", ...(live.length ? live.flatMap((f) => [`### ${f.byName ?? f.by}, ${String(f.at).slice(0, 10)}, on revision ${f.revision}${f.status === "reviewed" ? " (reviewed)" : ""}`, "", ...[["Recommendation", f.recommendation !== "none" ? f.recommendation : ""], ["Recommended Effective Level", f.recommendedEL ?? ""], ["Notes", f.notes], ["Encounter performance", f.encounter], ["Balance", f.balance], ["Mechanical issues", f.issues], ["Suggested improvements", f.suggestions], ["Automation problems", f.automation], ["Administrator's note", f.reviewNote ?? ""]].filter(([, v]) => v !== "" && v !== null && v !== undefined).map(([k, v]) => `- **${k}:** ${v}`), ""]) : ["- None recorded.", ""]),
    "## Suggested integration steps", "",
    "1. Read this proposal and the export package (`document` is the Foundry document exactly as shared).",
    `2. In the ${review?.destination || "destination"} module's source, add the document to the appropriate pack with a new official ID; do not reuse the shared ID \`${entry.id}\`.`,
    "3. Replace each `@shared-asset/…` picture reference with artwork the sourcebook may publish.",
    "4. Re-run the sourcebook's own verification and the Codex valuation; record Design Points and Effective Level.",
    "5. Release the sourcebook under its own process. Then, in the Shared Library, set this entry to Official (or Deprecated, pointing at the official version).", ""
  ];
  return lines.join("\n");
}

export const packageNames = (entry) => ({ json: `${slug(entry.name)}-export-package.json`, md: `${slug(entry.name)}-integration-proposal.md` });
