/**
 * Roles and what each may do. PURE AND SELF-CONTAINED ON PURPOSE: this exact file is copied into the
 * data repository (`.github/scripts/roles.mjs`), where the guard workflow uses the same rules to
 * judge every push. The module refuses what a role may not do; the guard undoes it if someone goes
 * round the module and writes to the repository directly. A test keeps the two copies identical.
 */
export const ROLES = Object.freeze(["viewer", "contributor", "editor", "administrator"]);
export const ROLE_LABEL = Object.freeze({ viewer: "Viewer", contributor: "Contributor", editor: "Editor", administrator: "Administrator" });
const rank = (role) => Math.max(0, ROLES.indexOf(role));
export const atLeast = (role, wanted) => rank(role) >= rank(wanted);

/** Administrators named by the manifest: the Gamesmaster who initialised the library, unless a list is given. */
export function administratorsOf(manifest) {
  const list = Array.isArray(manifest?.administrators) && manifest.administrators.length ? manifest.administrators : [manifest?.created?.by];
  return list.filter((x) => typeof x === "string" && x).map((x) => x.toLowerCase());
}

/**
 * A GitHub account's role. Someone with access to the repository but no contributor record is a
 * Viewer: they receive everything and publish nothing until an administrator adds them.
 * @param {Map<string,object>|object} contributors  by login (lower case)
 */
export function roleOf(login, contributors, manifest) {
  const key = String(login ?? "").toLowerCase(); if (!key) return "viewer";
  if (administratorsOf(manifest).includes(key)) return "administrator";
  const record = contributors instanceof Map ? contributors.get(key) : contributors?.[key];
  if (!record || record.active === false || !ROLES.includes(record.role)) return "viewer";
  return record.role;
}

/**
 * May this role do this? `owner` says whether the entry (or proposal) is the actor's own.
 * Actions: publish, updateEntry, variant, propose, withdrawProposal, decideProposal, archive,
 * restoreArchived, restoreRevision, deprecate, transferOwnership, deleteForever, manageContributors.
 */
export function can(role, action, { owner = false } = {}) {
  switch (action) {
    case "sync": return true;
    case "publish": case "variant": case "propose": case "feedback": return atLeast(role, "contributor");
    case "withdrawProposal": return owner && atLeast(role, "contributor");
    case "updateEntry": case "restoreRevision": case "deprecate": case "archive": case "restoreArchived": case "decideProposal":
      return atLeast(role, "editor") || (owner && atLeast(role, "contributor"));
    case "transferOwnership": case "deleteForever": case "manageContributors": case "manageReview": case "reviewFeedback": return role === "administrator";
    default: return false;
  }
}
export const REFUSAL = Object.freeze({
  publish: "Your role in this library is Viewer: you receive everything, but publishing needs an administrator to make you a Contributor.",
  variant: "Your role in this library is Viewer: you receive everything, but publishing needs an administrator to make you a Contributor.",
  propose: "Your role in this library is Viewer: proposing an update needs an administrator to make you a Contributor.",
  updateEntry: "Only the entry's owner, an Editor or an Administrator may update it. You can publish a variant or propose an update instead.",
  archive: "Only the entry's owner, an Editor or an Administrator may archive it.",
  deleteForever: "Only an Administrator may delete permanently.",
  manageContributors: "Only an Administrator may change who has access and in what role.",
  decideProposal: "Only the entry's owner, an Editor or an Administrator may approve or reject a proposal.",
  feedback: "Your role in this library is Viewer: recording feedback needs an administrator to make you a Contributor.",
  manageReview: "Only an Administrator may change an entry's review status or prepare it for a sourcebook.",
  reviewFeedback: "Only an Administrator may mark feedback as reviewed."
});

const ENTRY_RE = /^(?:(?:actors|items)\/[a-z-]+|journals|tables|scenes|macros)\/([A-Za-z0-9]{16})\.json$/;
const ARCHIVED_RE = /^archive\/entries\/([A-Za-z0-9]{16})\.json$/;
const SNAPSHOT_RE = /^archive\/revisions\/([A-Za-z0-9]{16})\/(\d+)\.json$/;
const PROPOSAL_RE = /^proposals\/([A-Za-z0-9]{16})\/([A-Za-z0-9]{16})\.json$/;
const FEEDBACK_RE = /^feedback\/([A-Za-z0-9]{16})\/([A-Za-z0-9]{16})\.json$/;
const REVIEW_RE = /^reviews\/([A-Za-z0-9]{16})\.json$/;
const CONTRIBUTOR_RE = /^contributors\/([A-Za-z0-9-]+)\.json$/;
const ASSET_RE = /^assets\/[a-z]+\/[0-9a-f]{64}\.[a-z0-9]+$/;
export const PATHS = Object.freeze({
  archived: (id) => `archive/entries/${id}.json`,
  snapshot: (id, revision) => `archive/revisions/${id}/${revision}.json`,
  proposal: (entryId, id) => `proposals/${entryId}/${id}.json`,
  contributor: (login) => `contributors/${String(login).toLowerCase()}.json`,
  feedback: (entryId, id) => `feedback/${entryId}/${id}.json`,
  review: (entryId) => `reviews/${entryId}.json`
});
export const parsePath = (path) => {
  let m;
  if ((m = ENTRY_RE.exec(path))) return { kind: "entry", id: m[1] };
  if ((m = ARCHIVED_RE.exec(path))) return { kind: "archived", id: m[1] };
  if ((m = SNAPSHOT_RE.exec(path))) return { kind: "snapshot", id: m[1], revision: Number(m[2]) };
  if ((m = PROPOSAL_RE.exec(path))) return { kind: "proposal", entry: m[1], id: m[2] };
  if ((m = FEEDBACK_RE.exec(path))) return { kind: "feedback", entry: m[1], id: m[2] };
  if ((m = REVIEW_RE.exec(path))) return { kind: "review", entry: m[1] };
  if ((m = CONTRIBUTOR_RE.exec(path))) return { kind: "contributor", login: m[1].toLowerCase() };
  if (ASSET_RE.test(path)) return { kind: "asset" };
  if (path === "manifest.json") return { kind: "manifest" };
  if (path === "index.json") return { kind: "index" };
  return { kind: "other" };
};
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

/**
 * Judge one push: the repository's files before and after, and who pushed. Roles are read from the
 * BEFORE state, so nobody can promote themselves in the push being judged.
 * @param {object} o
 * @param {string} o.actor                  the authenticated GitHub login that pushed
 * @param {Map<string,string>} o.before     path → file text (artwork may be any non-empty marker)
 * @param {Map<string,string>} o.after
 * @returns {{ok:boolean, role:string, violations:{path:string,reason:string}[]}}
 */
export function judgePush({ actor, before, after }) {
  const me = String(actor ?? "").toLowerCase();
  const manifest = before.has("manifest.json") ? parse(before.get("manifest.json")) : null;
  const violations = []; const bad = (path, reason) => violations.push({ path, reason });
  // An empty library: whoever initialises it becomes its administrator.
  if (!manifest) return { ok: true, role: "administrator", violations };
  const contributors = new Map();
  for (const [path, text] of before) { const p = parsePath(path); if (p.kind === "contributor") { const c = parse(text); if (c) contributors.set(p.login, c); } }
  const role = roleOf(me, contributors, manifest);
  const entriesIn = (files) => { const m = new Map(); for (const [path, text] of files) { const p = parsePath(path); if (p.kind === "entry") m.set(p.id, { path, text }); } return m; };
  const oldEntries = entriesIn(before); const newEntries = entriesIn(after);
  const changed = new Set(); for (const [p, t] of after) if (before.get(p) !== t) changed.add(p); for (const p of before.keys()) if (!after.has(p)) changed.add(p);
  if (!changed.size) return { ok: true, role, violations };
  if (role === "viewer") { for (const p of changed) bad(p, "A Viewer may not change the library."); return { ok: false, role, violations }; }
  const admin = role === "administrator"; const editor = atLeast(role, "editor");
  const ownerOf = (entry) => String(entry?.owner ?? entry?.author?.login ?? "").toLowerCase();
  const handled = new Set();

  for (const [id, now] of newEntries) {
    const was = oldEntries.get(id);
    if (was && was.text === now.text && was.path === now.path) continue;
    handled.add(now.path); if (was) handled.add(was.path);
    const entry = parse(now.text);
    if (!entry || entry.id !== id) { bad(now.path, "The entry is not valid JSON or its ID does not match its file name."); continue; }
    if (!was) {
      const archived = before.has(PATHS.archived(id)) ? parse(before.get(PATHS.archived(id))) : null;
      if (archived) {
        if (!(editor || ownerOf(archived) === me)) bad(now.path, "Only the owner, an Editor or an Administrator may restore an archived entry.");
        if (String(entry.author?.login ?? "").toLowerCase() !== String(archived.author?.login ?? "").toLowerCase()) bad(now.path, "A restored entry must keep its original author.");
        if (entry.revision !== archived.revision + 1) bad(now.path, "A restored entry must be the next revision.");
      } else {
        if (String(entry.author?.login ?? "").toLowerCase() !== me || ownerOf(entry) !== me) bad(now.path, "A new entry must be published under the account that pushed it.");
        if (entry.revision !== 1) bad(now.path, "A new entry must start at revision 1.");
      }
      continue;
    }
    const old = parse(was.text);
    if (!old) { if (!admin) bad(now.path, "Only an Administrator may replace a damaged entry."); continue; }
    if (!(editor || ownerOf(old) === me)) bad(now.path, "Only the owner, an Editor or an Administrator may update this entry.");
    if (String(entry.author?.login ?? "").toLowerCase() !== String(old.author?.login ?? "").toLowerCase() || (entry.origin?.documentId ?? null) !== (old.origin?.documentId ?? null)) bad(now.path, "An entry's original author and origin may not be changed.");
    if (ownerOf(entry) !== ownerOf(old) && !admin) bad(now.path, "Only an Administrator may transfer ownership.");
    if (entry.revision !== old.revision + 1) bad(now.path, "An update must be the next revision.");
    if (after.get(PATHS.snapshot(id, old.revision)) !== was.text) bad(now.path, "The previous revision must be kept in the archive in the same change.");
  }
  for (const [id, was] of oldEntries) {
    if (newEntries.has(id)) continue;
    handled.add(was.path);
    const old = parse(was.text); const kept = after.get(PATHS.archived(id));
    if (kept === undefined) { if (!admin) bad(was.path, "Only an Administrator may delete an entry permanently. Archive it instead."); continue; }
    if (!(editor || ownerOf(old) === me)) bad(was.path, "Only the owner, an Editor or an Administrator may archive this entry.");
    const stored = parse(kept);
    if (!stored || stored.id !== id || stored.checksum !== old?.checksum) bad(was.path, "The archived copy must be the entry that was removed.");
  }

  for (const path of changed) {
    if (handled.has(path)) continue;
    const p = parsePath(path); const was = before.get(path); const now = after.get(path);
    if (p.kind === "index") continue;
    if (p.kind === "asset") { if (was !== undefined && !admin) bad(path, now === undefined ? "Only an Administrator may remove artwork." : "Artwork is stored under its checksum and may not be replaced."); continue; }
    if (p.kind === "snapshot") {
      if (was !== undefined) { if (!admin) bad(path, "Archived revisions may not be changed or removed."); continue; }
      const live = oldEntries.get(p.id); if (!live || live.text !== now) { const arch = before.get(PATHS.archived(p.id)); if (arch === undefined && !admin) bad(path, "An archived revision must be the entry as it stood."); }
      continue;
    }
    if (p.kind === "archived") {
      if (was === undefined) { if (!oldEntries.has(p.id) && !admin) bad(path, "Only an entry being archived may be added to the archive."); continue; }
      if (now === undefined) { if (!newEntries.has(p.id) && !admin) bad(path, "Only an Administrator may delete an archived entry permanently."); continue; }
      if (!admin) bad(path, "An archived entry may not be edited.");
      continue;
    }
    if (p.kind === "proposal") {
      const proposal = parse(now ?? ""); const old = parse(was ?? "");
      if (was === undefined) { if (!proposal || String(proposal.by ?? "").toLowerCase() !== me || proposal.status !== "pending" || proposal.entry !== p.entry) bad(path, "A proposal must be submitted as pending under the account that pushed it."); continue; }
      if (now === undefined) { if (!admin) bad(path, "Only an Administrator may delete a proposal's record."); continue; }
      const target = parse((oldEntries.get(p.entry) ?? {}).text ?? "") ?? parse(before.get(PATHS.archived(p.entry)) ?? "");
      const mine = String(old?.by ?? "").toLowerCase() === me;
      const decider = editor || ownerOf(target) === me;
      if (proposal?.status === "withdrawn") { if (!mine && !admin) bad(path, "Only its author may withdraw a proposal."); }
      else if (["approved", "rejected"].includes(proposal?.status)) { if (!decider) bad(path, "Only the entry's owner, an Editor or an Administrator may decide a proposal."); }
      else if (!(mine && proposal?.status === "pending") && !admin) bad(path, "A proposal may only be withdrawn, approved or rejected.");
      if (proposal && old && String(proposal.by ?? "").toLowerCase() !== String(old.by ?? "").toLowerCase()) bad(path, "A proposal's author may not be changed.");
      continue;
    }
    if (p.kind === "feedback") {
      // Feedback is kept apart from the mechanics: any Contributor may add their own; only its author may change or withdraw it; only an Administrator may mark it reviewed or remove it.
      const fb = parse(now ?? ""); const old = parse(was ?? "");
      if (now === undefined) { if (!admin) bad(path, "Only an Administrator may delete feedback."); continue; }
      if (!fb || fb.entry !== p.entry || fb.id !== p.id) { bad(path, "A feedback record must name its own entry and ID."); continue; }
      if (was === undefined) { if (!atLeast(role, "contributor") || String(fb.by ?? "").toLowerCase() !== me || fb.status !== "open") bad(path, "Feedback must be recorded as open under the account that pushed it, by a Contributor or above."); continue; }
      if (old && String(fb.by ?? "").toLowerCase() !== String(old.by ?? "").toLowerCase()) bad(path, "Feedback's author may not be changed.");
      if (old && fb.revision !== old.revision) bad(path, "Feedback stays with the revision it was written about.");
      const mine = String(old?.by ?? "").toLowerCase() === me;
      if (fb.status === "reviewed" || old?.status === "reviewed") { if (!admin) bad(path, "Only an Administrator may mark feedback as reviewed or change reviewed feedback."); }
      else if (!mine && !admin) bad(path, "Only its author may change or withdraw feedback.");
      continue;
    }
    if (!admin) bad(path, p.kind === "contributor" ? "Only an Administrator may change contributors and roles." : p.kind === "manifest" ? "Only an Administrator may change the library's manifest." : p.kind === "review" ? "Only an Administrator may change an entry's review status." : "Only an Administrator may change this file.");
  }
  return { ok: violations.length === 0, role, violations };
}
