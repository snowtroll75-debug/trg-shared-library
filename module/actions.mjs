/** What the context-menu and sheet actions do. Each takes a document; none changes it unless it says so. */
import { MODULE_ID, SHARED_PACKS, packCollection } from "./constants.mjs";
import { canonical, clone, newSharedId, sha256Hex } from "./ids.mjs";
import { packsFor } from "./schema.mjs";
import { buildPublication, DEFAULT_OPTIONS } from "./publish.mjs";
import { classifyDependencies, STATUS_LABEL } from "./dependencies.mjs";
import { sanitise } from "./serialise.mjs";
import { localiseImages } from "./assets.mjs";
import { services, environment, linkOf, entryOf, isSharedPackDoc, sharedDocument, liveMeta, liveState, publishDocuments, readLocalFile, runSync } from "./foundry.mjs";
import { openPublishDialog } from "./publish-dialog.mjs";
import { getSetting } from "./settings.mjs";
import { redact } from "./log.mjs";
import { ACTION_ICONS, actionsFor as pureActionsFor } from "./links.mjs";
import { diffDocuments, describeSummary } from "./diff.mjs";
import { remoteView, allowed, importRevision, afterLibraryChange, toggleFavourite, favourites, copyState, packLabel } from "./local.mjs";
export { ACTION_ICONS };

const { DialogV2 } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TRGSL.${key}`, data) : game.i18n.localize(`TRGSL.${key}`));
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const table = (head, rows) => `<table class="trgsl-table"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr class="${r.bad ? "bad" : ""}">${r.cells.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
export function report(title, html, { width = 640 } = {}) {
  return DialogV2.wait({ window: { title, icon: "fa-solid fa-book-atlas" }, classes: ["trgsl", "trgsl-dialog"], position: { width }, content: `<div class="trgsl-report">${html}</div>`, buttons: [{ action: "ok", label: L("action.close"), default: true }], rejectClose: false });
}

export const actionsFor = (doc) => pureActionsFor(doc, { isGM: game.user?.isGM, login: services().auth.session().login });

async function dryBuild(doc) {
  const s = services(); const session = s.auth.session(); const link = linkOf(doc);
  const source = doc.toObject(); source._id = doc.id;
  const pack = link?.pack && packsFor(doc.documentName, doc.type, source).some((p) => p.key === link.pack) ? link.pack : packsFor(doc.documentName, doc.type, source)[0]?.key;
  return buildPublication({ source, documentType: doc.documentName, pack, id: link?.id ?? newSharedId(), mode: "new", meta: liveMeta(doc), live: liveState(doc), options: { ...DEFAULT_OPTIONS, gmNotes: getSetting("includeGmNotes") }, author: { login: session.login ?? "local", name: session.name ?? "" }, context: s.publisher.context, io: { read: readLocalFile, hash: (b) => sha256Hex(b) }, existingAssets: new Map() });
}
async function contextFor(included = new Set()) {
  const s = services(); const env = environment(); let remote = null;
  try { remote = await s.publisher.remote(); } catch { remote = null; }
  return { online: Boolean(remote), ctx: { system: env.system, modules: env.modules, hasCompendium: env.hasCompendium, localShared: new Set((await s.packs.localIndex()).keys()), libraryShared: new Set(remote?.entries.keys() ?? []), localAssets: await s.assets.list(), libraryAssets: new Set(remote?.assets.keys() ?? []), included } };
}

export const ACTIONS = {
  publish: (doc) => openPublishDialog(doc, "new"),
  update: (doc) => openPublishDialog(doc, "update"),
  variant: (doc) => openPublishDialog(doc, "variant"),

  async view(doc) {
    const shared = await sharedDocument(linkOf(doc));
    if (!shared) return ui.notifications.warn(L("action.notLocal"));
    return shared.sheet.render({ force: true });
  },

  async dependencies(doc) {
    let entry;
    if (isSharedPackDoc(doc)) entry = entryOf(doc);
    else { try { entry = (await dryBuild(doc)).entry; } catch (error) { return report(L("menu.dependencies"), `<p class="trgsl-bad">${esc(redact(error.message))}</p>`); } }
    const { online, ctx } = await contextFor(new Set((entry.dependencies ?? []).filter((d) => d.kind === "asset").map((d) => d.sha256).filter(() => !isSharedPackDoc(doc))));
    const c = classifyDependencies(entry, ctx);
    const rows = c.rows.map((r) => ({ bad: ["missing", "incompatible", "unresolved"].includes(r.status), cells: [esc(r.label), `<span class="trgsl-status trgsl-status-${r.status}">${esc(STATUS_LABEL[r.status])}</span>`, esc(r.note)] }));
    return report(`${L("menu.dependencies")}: ${doc.name}`, `${online ? "" : `<p class="trgsl-note">${esc(L("action.offlineCheck"))}</p>`}<p>${esc(L("action.depSummary", { total: c.rows.length, missing: c.missing, unresolved: c.unresolved + c.incompatible }))}</p>${table([L("action.col.needs"), L("action.col.status"), L("action.col.detail")], rows)}`, { width: 760 });
  },

  /** Structural checks: can this be serialised, does it pass the entry schema, what would be flagged. Rules checks come with Stage 4. */
  async validate(doc) {
    const lines = [];
    try {
      const b = await dryBuild(doc);
      lines.push({ ok: true, text: L("validate.schema") }, { ok: true, text: L("validate.size", { kb: Math.max(1, Math.round(b.text.length / 1024)) }) });
      for (const i of b.issues) lines.push({ ok: false, text: `${i.text} (${i.value})` });
      for (const w of b.report.worldLinks) lines.push({ ok: false, text: L("publish.warn.worldLink", { ref: w.ref }) });
      if (b.report.scripts) lines.push({ ok: false, text: L("publish.warn.scripts", { n: b.report.scripts }) });
      if (b.report.removedEffects.length) lines.push({ ok: true, text: L("validate.tempEffects", { n: b.report.removedEffects.length }) });
      if (b.report.privateFields.length) lines.push({ ok: true, text: L("publish.note.private", { n: b.report.privateFields.length }) });
      const { ctx } = await contextFor(new Set(b.entry.assets.map((a) => a.sha256))); const c = classifyDependencies(b.entry, ctx);
      lines.push({ ok: c.missing + c.incompatible === 0, text: L("action.depSummary", { total: c.rows.length, missing: c.missing, unresolved: c.unresolved + c.incompatible }) });
    } catch (error) { lines.push({ ok: false, text: redact(error.message) }); }
    const html = `<ul class="trgsl-checks">${lines.map((l) => `<li class="${l.ok ? "ok" : "bad"}"><i class="fa-solid ${l.ok ? "fa-circle-check" : "fa-triangle-exclamation"}" inert></i> ${esc(l.text)}</li>`).join("")}</ul><p class="trgsl-note">${esc(L("validate.scope"))}</p>`;
    return report(`${L("menu.validate")}: ${doc.name}`, html);
  },

  /** Revisions of an entry: what changed in each, import any of them, compare, or restore one as a new revision. */
  async history(doc) {
    const shared = isSharedPackDoc(doc) ? doc : await sharedDocument(linkOf(doc));
    const e = entryOf(shared);
    if (!e) return ui.notifications.warn(L("action.notLocal"));
    return showHistory({ id: e.id, name: shared.name, revisions: e.revisions ?? [], authorName: e.authorName ?? e.author, owner: e.owner ?? e.author, yours: linkOf(doc)?.revision ?? null });
  },

  /** Field-by-field differences between this document (as it would be published) and the shared version. */
  async compare(doc) {
    const link = linkOf(doc); const shared = await sharedDocument(link);
    if (!shared) return ui.notifications.warn(L("action.notLocal"));
    const e = entryOf(shared);
    const theirs = clone(shared.toObject()); delete theirs._id; if (theirs.flags) delete theirs.flags[MODULE_ID];
    const { publishableForComparison } = await import("./local.mjs");
    const diffs = diffDocuments(await publishableForComparison(doc, link), theirs); const state = await copyState(doc);
    const head = `<p>${esc(L("action.compareIntro", { name: shared.name, version: e.version, revision: e.revision, yours: link.revision ?? "?" }))}</p><p><strong>${esc(L(`copy.${state.kind}`))}</strong>${state.behind ? ` · ${esc(L("copy.behind"))}` : ""}</p>`;
    return report(`${L("menu.compare")}: ${doc.name}`, diffs.length ? `${head}<p>${esc(L("action.compareCount", { n: diffs.length }))}</p>${diffTable(diffs, L("action.col.yours"), L("action.col.shared"))}` : `${head}<p class="trgsl-ok">${esc(L("action.compareSame"))}</p>`, { width: 820 });
  },

  propose: (doc) => openPublishDialog(doc, "propose"),
  updateLocal: async (doc) => (await import("./merge-window.mjs")).openMergeWindow(doc, "updateLocal"),
  resolve: async (doc) => (await import("./merge-window.mjs")).openMergeWindow(doc, "conflict"),

  /** Import Local Copy: an independent document in this world, which later revisions never change. */
  async import(doc) {
    const e = entryOf(doc); if (!e) return null;
    const made = await game.collections.get(doc.documentName).importFromCompendium(game.packs.get(doc.pack), doc.id, {}, { keepId: false });
    ui.notifications.info(L("action.imported", { name: made.name }));
    return made;
  },
  async favourite(doc) { const e = entryOf(doc); if (!e) return; const on = await toggleFavourite(e.id); ui.notifications.info(L(on ? "action.favouriteOn" : "action.favouriteOff", { name: doc.name })); },

  async disconnect(doc) {
    const yes = await DialogV2.confirm({ window: { title: L("menu.disconnect") }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${esc(L("action.disconnectAsk", { name: doc.name }))}</p>`, rejectClose: false });
    if (!yes) return null;
    await doc.update({ [`flags.${MODULE_ID}.link`]: null }, { render: false, trgSharedLibrarySync: true });
    return ui.notifications.info(L("action.disconnected", { name: doc.name }));
  },

  async syncEntry(doc) { const e = entryOf(doc); if (e?.id) await runSync({ filter: { ids: [e.id] }, includeHeld: true }); }
};

const short = (v) => esc(String(v ?? "–").slice(0, 90));
const diffTable = (diffs, left, right) => table([L("action.col.field"), left, right], diffs.slice(0, 150).map((d) => ({ cells: [`<span class="trgsl-path">${esc(d.label)}</span>`, short(d.a), short(d.b)] })));

/** The history window for an entry. Works from the revisions stored with the shared compendium entry or the index. */
export async function showHistory({ id, name, revisions, authorName, owner, yours = null }) {
  const list = [...revisions].reverse(); const latest = list[0]?.revision;
  const rows = list.map((r) => ({ cells: [esc(r.version), esc(String(r.revision)) + (yours === r.revision ? ` <em>${esc(L("action.yours"))}</em>` : ""), esc(new Date(r.date).toLocaleString()), esc(r.by) + (r.approvedBy ? ` <em>(${esc(L("action.approvedBy", { name: r.approvedBy }))})</em>` : ""), esc(r.notes || "–") + (describeSummary(r.changes) ? `<br><em class="trgsl-muted">${esc(describeSummary(r.changes))}</em>` : "")] }));
  const select = `<div class="form-group"><label>${esc(L("history.pick"))}</label><select name="revision">${list.map((r) => `<option value="${r.revision}">${esc(L("history.option", { revision: r.revision, version: r.version }))}</option>`).join("")}</select></div>`;
  await remoteView(); const mayRestore = allowed("restoreRevision", { owner });
  const read = (event, button) => Number(new foundry.applications.ux.FormDataExtended(button.form).object.revision);
  const buttons = [{ action: "import", label: L("history.import"), icon: "fa-solid fa-file-import", callback: read }, { action: "compare", label: L("history.compare"), icon: "fa-solid fa-code-compare", callback: read }];
  if (mayRestore) buttons.push({ action: "restore", label: L("history.restore"), icon: "fa-solid fa-clock-rotate-left", callback: read });
  buttons.push({ action: "close", label: L("action.close"), default: true, callback: () => null });
  let chosen = null;
  const action = await DialogV2.wait({ window: { title: `${L("menu.history")}: ${name}`, icon: "fa-solid fa-clock-rotate-left" }, classes: ["trgsl", "trgsl-dialog"], position: { width: 780 }, rejectClose: false,
    content: `<div class="trgsl-report"><p>${esc(L("action.historyIntro", { author: authorName, n: rows.length }))}</p>${table([L("action.col.version"), L("action.col.revision"), L("action.col.date"), L("action.col.by"), L("action.col.notes")], rows)}</div>${select}`,
    buttons: buttons.map((b) => ({ ...b, callback: (event, button) => { chosen = b.callback(event, button); return b.action; } })) });
  if (!action || action === "close" || !chosen) return null;
  const s = services();
  try {
    if (action === "import") { const made = await importRevision(id, chosen); ui.notifications.info(L("history.imported", { name: made.name, revision: chosen })); return made; }
    if (action === "compare") {
      const [old, now] = await Promise.all([s.publisher.revision(id, chosen), s.publisher.revision(id, null)]);
      const diffs = diffDocuments(old.document, now.document);
      return report(`${L("history.compare")}: ${name}`, `<p>${esc(L("history.compareIntro", { a: chosen, b: now.revision }))}</p>${diffs.length ? diffTable(diffs, L("history.colOld", { revision: chosen }), L("history.colNow", { revision: now.revision })) : `<p class="trgsl-ok">${esc(L("action.compareSame"))}</p>`}`, { width: 820 });
    }
    if (action === "restore") {
      if (chosen === latest) return ui.notifications.warn(L("history.isCurrent"));
      const yes = await DialogV2.confirm({ window: { title: L("history.restore") }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${esc(L("history.restoreAsk", { name, revision: chosen }))}</p>`, rejectClose: false });
      if (!yes) return null;
      const out = await s.publisher.restoreRevision(id, chosen); await afterLibraryChange([id]);
      return ui.notifications.info(L("history.restored", { name, revision: chosen, now: out.entry.revision }));
    }
  } catch (error) { return report(L("menu.history"), `<p class="trgsl-bad">${esc(redact(error.message))} ${esc(error.recovery ?? "")}</p>`); }
  return null;
}

/** Run a library operation chosen in the dashboard, show what happened, and refresh. */
async function operate(title, fn, ids = null) {
  try { const out = await fn(services().publisher); await afterLibraryChange(ids); return out; }
  catch (error) { await report(title, `<p class="trgsl-bad">${esc(redact(error.message))} ${esc(error.recovery ?? "")}</p><p>${esc(L("bulk.nothing"))}</p>`); return null; }
}
const ask = (title, content, buttons) => DialogV2.wait({ window: { title, icon: "fa-solid fa-book-atlas" }, classes: ["trgsl", "trgsl-dialog"], position: { width: 520 }, content, buttons, rejectClose: false });
const formOf = (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object;

/** Archive an entry, after showing what depends on it. Campaign copies are never touched. */
export async function archiveEntry(id) {
  const v = await remoteView({ force: true }); const row = v.index.entries?.[id]; if (!row) return null;
  const { dependentsOf } = await import("./publish.mjs"); const deps = dependentsOf(v.index, id);
  const others = Object.entries(v.index.entries).filter(([k, r]) => k !== id && r.status !== "archived" && r.documentType === row.documentType).map(([k, r]) => `<option value="${k}">${esc(r.name)} (${esc(r.version)})</option>`).join("");
  const warn = deps.length ? `<ul class="trgsl-warnings">${deps.map((d) => `<li><i class="fa-solid fa-triangle-exclamation" inert></i> ${esc(L(`archive.dep.${d.why}`, { name: d.name }))}</li>`).join("")}</ul>` : `<p class="trgsl-ok">${esc(L("archive.noDeps"))}</p>`;
  const data = await ask(`${L("archive.title")}: ${row.name}`, `<p>${esc(L("archive.intro", { name: row.name }))}</p>${warn}<div class="form-group"><label>${esc(L("archive.reason"))}</label><input type="text" name="reason" autocomplete="off"></div><div class="form-group"><label>${esc(L("archive.replacement"))}</label><select name="replacement"><option value="">${esc(L("archive.none"))}</option>${others}</select></div>`,
    [{ action: "archive", label: L("archive.button"), icon: "fa-solid fa-box-archive", callback: formOf }, { action: "cancel", label: L("publish.cancel"), default: true, callback: () => null }]);
  if (!data || data === "cancel" || typeof data !== "object") return null;
  const out = await operate(L("archive.title"), (p) => p.archive(id, { reason: data.reason, replacement: data.replacement || null }));
  if (out) ui.notifications.info(L("archive.done", { name: row.name }));
  return out;
}
export async function restoreArchivedEntry(id, name) {
  const out = await operate(L("archive.restoreTitle"), (p) => p.restoreArchived(id), [id]);
  if (out) ui.notifications.info(L("archive.restored", { name }));
  return out;
}
export async function deprecateEntry(id) {
  const v = await remoteView({ force: true }); const row = v.index.entries?.[id]; if (!row) return null;
  if (row.status === "deprecated") { const out = await operate(L("deprecate.title"), (p) => p.deprecate(id, { undo: true }), [id]); if (out) ui.notifications.info(L("deprecate.undone", { name: row.name })); return out; }
  const others = Object.entries(v.index.entries).filter(([k, r]) => k !== id && r.status !== "archived" && r.documentType === row.documentType).map(([k, r]) => `<option value="${k}">${esc(r.name)} (${esc(r.version)})</option>`).join("");
  const data = await ask(`${L("deprecate.title")}: ${row.name}`, `<p>${esc(L("deprecate.intro", { name: row.name }))}</p><div class="form-group"><label>${esc(L("archive.replacement"))}</label><select name="replacement"><option value="">${esc(L("archive.none"))}</option>${others}</select></div><div class="form-group"><label>${esc(L("archive.reason"))}</label><input type="text" name="reason" autocomplete="off"></div>`,
    [{ action: "ok", label: L("deprecate.button"), icon: "fa-solid fa-ban", callback: formOf }, { action: "cancel", label: L("publish.cancel"), default: true, callback: () => null }]);
  if (!data || typeof data !== "object") return null;
  const out = await operate(L("deprecate.title"), (p) => p.deprecate(id, { replacement: data.replacement || null, reason: data.reason }), [id]);
  if (out) ui.notifications.info(L("deprecate.done", { name: row.name }));
  return out;
}
/** Permanent deletion: administrators only, and only after typing the entry's name. */
export async function deleteEntryForever(id) {
  const v = await remoteView({ force: true }); const row = v.index.entries?.[id]; if (!row) return null;
  const { dependentsOf } = await import("./publish.mjs"); const deps = dependentsOf(v.index, id);
  const warn = deps.length ? `<ul class="trgsl-warnings">${deps.map((d) => `<li><i class="fa-solid fa-triangle-exclamation" inert></i> ${esc(L(`archive.dep.${d.why}`, { name: d.name }))}</li>`).join("")}</ul>` : "";
  const data = await ask(`${L("delete.title")}: ${row.name}`, `<p class="trgsl-bad"><strong>${esc(L("delete.intro", { name: row.name }))}</strong></p>${warn}<p>${esc(L("delete.type"))}</p><input type="text" name="confirm" autocomplete="off">`,
    [{ action: "delete", label: L("delete.button"), icon: "fa-solid fa-trash", callback: formOf }, { action: "cancel", label: L("publish.cancel"), default: true, callback: () => null }]);
  if (!data || typeof data !== "object") return null;
  if (String(data.confirm ?? "").trim() !== row.name) { ui.notifications.warn(L("delete.mismatch")); return null; }
  const out = await operate(L("delete.title"), (p) => p.deleteForever(id));
  if (out) ui.notifications.info(L("delete.done", { name: row.name }));
  return out;
}

/** Review a proposal: what it changes, then approve, reject (with a reason) or, for its author, withdraw. */
export async function reviewProposal(header) {
  const s = services(); const v = await remoteView();
  let full; let current;
  try { full = await s.publisher.proposal(header.entry, header.id); current = await s.publisher.revision(header.entry, null).catch(() => null); }
  catch (error) { return report(L("proposal.title"), `<p class="trgsl-bad">${esc(redact(error.message))}</p>`); }
  const diffs = current ? diffDocuments(current.document, full.proposed.document) : [];
  const row = v.index.entries?.[header.entry]; const mine = String(full.by).toLowerCase() === v.me; const pending = full.status === "pending";
  const mayDecide = pending && !mine && allowed("decideProposal", row); const outdated = current && current.revision !== full.baseRevision;
  const body = `<div class="trgsl-report"><p>${esc(L("proposal.intro", { by: full.byName ?? full.by, date: new Date(full.date).toLocaleString(), base: full.baseRevision, status: L(`proposal.status.${full.status}`) }))}</p>${full.notes ? `<p><strong>${esc(L("action.col.notes"))}:</strong> ${esc(full.notes)}</p>` : ""}${full.reason ? `<p><strong>${esc(L("proposal.reason"))}:</strong> ${esc(full.reason)}</p>` : ""}${outdated && pending ? `<p class="trgsl-bad">${esc(L("proposal.outdated", { now: current.revision }))}</p>` : ""}${diffs.length ? diffTable(diffs, L("proposal.colNow"), L("proposal.colProposed")) : `<p>${esc(L("proposal.noDiff"))}</p>`}</div>${mayDecide ? `<div class="form-group"><label>${esc(L("proposal.reason"))}</label><input type="text" name="reason" autocomplete="off"></div>` : ""}`;
  const buttons = [];
  if (mayDecide && !outdated) buttons.push({ action: "approved", label: L("proposal.approve"), icon: "fa-solid fa-check", callback: formOf });
  if (mayDecide) buttons.push({ action: "rejected", label: L("proposal.reject"), icon: "fa-solid fa-xmark", callback: formOf });
  if (pending && mine) buttons.push({ action: "withdrawn", label: L("proposal.withdraw"), icon: "fa-solid fa-rotate-left", callback: formOf });
  buttons.push({ action: "close", label: L("action.close"), default: true, callback: () => null });
  let form = null;
  const decision = await DialogV2.wait({ window: { title: `${L("proposal.title")}: ${full.name}`, icon: "fa-solid fa-paper-plane" }, classes: ["trgsl", "trgsl-dialog"], position: { width: 820 }, content: body, rejectClose: false, buttons: buttons.map((b) => ({ ...b, callback: (e, btn) => { form = b.callback(e, btn); return b.action; } })) });
  if (!decision || decision === "close") return null;
  const out = await operate(L("proposal.title"), (p) => p.decideProposal(header.entry, header.id, { decision, reason: form?.reason ?? "" }), decision === "approved" ? [header.entry] : null);
  if (out) ui.notifications.info(L(`proposal.done.${decision}`, { name: full.name }));
  return out;
}

/** Add a contributor or change a role. The account must also be a collaborator on the repository at GitHub to reach it at all. */
export async function editContributor(existing = null) {
  const roles = ["viewer", "contributor", "editor", "administrator"];
  const data = await ask(L(existing ? "contributor.edit" : "contributor.add"), `<p>${esc(L("contributor.intro"))}</p><div class="form-group"><label>${esc(L("contributor.login"))}</label><input type="text" name="login" value="${esc(existing?.login ?? "")}" ${existing ? "readonly" : ""} autocomplete="off"></div><div class="form-group"><label>${esc(L("contributor.name"))}</label><input type="text" name="name" value="${esc(existing?.name ?? "")}" autocomplete="off"></div><div class="form-group"><label>${esc(L("contributor.role"))}</label><select name="role">${roles.map((r) => `<option value="${r}" ${r === (existing?.role ?? "contributor") ? "selected" : ""}>${esc(L(`role.${r}`))} — ${esc(L(`role.does.${r}`))}</option>`).join("")}</select></div><div class="form-group"><label>${esc(L("contributor.active"))}</label><input type="checkbox" name="active" ${existing?.active === false ? "" : "checked"}></div>`,
    [{ action: "save", label: L("contributor.save"), icon: "fa-solid fa-user-check", default: true, callback: formOf }, { action: "cancel", label: L("publish.cancel"), callback: () => null }]);
  if (!data || typeof data !== "object") return null;
  const out = await operate(L("contributor.edit"), (p) => p.setContributor({ login: data.login, name: data.name, role: data.role, active: data.active }));
  if (out) ui.notifications.info(L("contributor.saved", { login: out.contributor.login, role: L(`role.${out.contributor.role}`) }));
  return out;
}
export { favourites, packLabel };

export const runAction = (key, doc) => Promise.resolve(ACTIONS[key]?.(doc)).catch((error) => { console.error(error); ui.notifications.error(redact(error.message)); });

/** One window listing what can be done with a document: used from sheet headers. */
export async function chooseAction(doc) {
  const keys = actionsFor(doc); if (!keys.length) return null;
  const choice = await DialogV2.wait({ window: { title: `${L("sidebar.button")}: ${doc.name}`, icon: "fa-solid fa-book-atlas" }, classes: ["trgsl", "trgsl-dialog", "trgsl-actions"], position: { width: 360 }, content: `<p>${esc(L("action.choose"))}</p>`, buttons: keys.map((k) => ({ action: k, label: L(`menu.${k}`), icon: `fa-solid ${ACTION_ICONS[k]}` })), rejectClose: false });
  return choice ? runAction(choice, doc) : null;
}

/** Publish a folder (or any list of documents) in one go: tick what goes, one commit for all of it. */
export async function bulkPublish(docs, title) {
  const me = services().auth.session().login;
  const rows = docs.map((doc) => { const link = linkOf(doc); const packs = packsFor(doc.documentName, doc.type, doc.toObject()); const mode = link?.id ? (link.role !== "copy" && (!link.author || link.author === me) ? "update" : "variant") : "new"; return { doc, link, packs, mode }; }).filter((r) => r.packs.length);
  if (!rows.length) return ui.notifications.warn(L("bulk.none"));
  const body = rows.map((r, i) => `<tr><td><input type="checkbox" name="pick.${i}" ${r.mode === "variant" ? "" : "checked"}></td><td>${esc(r.doc.name)}</td><td>${esc(r.doc.type ?? r.doc.documentName)}</td><td><select name="pack.${i}">${r.packs.map((p) => `<option value="${p.key}">${esc(p.label.replace(/^Shared /, ""))}</option>`).join("")}</select></td><td>${esc(L(`bulk.mode.${r.mode}`))}</td></tr>`).join("");
  const content = `<p>${esc(L("bulk.intro", { n: rows.length }))}</p><div class="trgsl-scroll"><table class="trgsl-table"><thead><tr><th></th><th>${esc(L("bulk.col.name"))}</th><th>${esc(L("bulk.col.type"))}</th><th>${esc(L("publish.field.category"))}</th><th>${esc(L("bulk.col.action"))}</th></tr></thead><tbody>${body}</tbody></table></div>
    <div class="trgsl-options"><label class="checkbox"><input type="checkbox" name="art" checked> ${esc(L("bulk.art"))}</label><label class="checkbox"><input type="checkbox" name="gmNotes" ${getSetting("includeGmNotes") ? "checked" : ""}> ${esc(L("publish.option.gmNotes"))}</label><label class="checkbox"><input type="checkbox" name="restored" checked> ${esc(L("bulk.restored"))}</label></div>
    <label class="trgsl-block">${esc(L("publish.field.notes"))}</label><input type="text" name="notes" autocomplete="off">`;
  const data = await DialogV2.wait({ window: { title: title ?? L("bulk.title"), icon: "fa-solid fa-cloud-arrow-up" }, classes: ["trgsl", "trgsl-dialog"], position: { width: 720 }, content, rejectClose: false,
    buttons: [{ action: "publish", label: L("publish.publishButton"), icon: "fa-solid fa-cloud-arrow-up", default: true, callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, { action: "cancel", label: L("publish.cancel") }] });
  if (!data || data === "cancel") return null;
  const options = { ...DEFAULT_OPTIONS, portrait: data.art, token: data.art, icons: data.art, otherArt: data.art, gmNotes: data.gmNotes, state: data.restored ? "restored" : "asIs" };
  const items = rows.map((r, i) => ({ r, i })).filter(({ i }) => data[`pick.${i}`]).map(({ r, i }) => ({ doc: r.doc, pack: r.mode === "update" ? r.link.pack : data[`pack.${i}`], mode: r.mode, id: r.mode === "update" ? r.link.id : newSharedId(), baseRevision: r.mode === "update" ? r.link.revision : undefined, parent: r.mode === "variant" ? { id: r.link.id, revision: r.link.revision, version: r.link.version } : null, meta: { notes: data.notes }, options }));
  if (!items.length) return null;
  ui.notifications.info(L("bulk.working", { n: items.length }));
  const out = await publishDocuments(items);
  if (out.ok) return ui.notifications.info(L("bulk.done", { n: out.result.published.length, same: out.result.unchanged.length }));
  if (out.queued) return ui.notifications.warn(L("bulk.queued", { n: items.length }));
  return report(L("bulk.title"), `<p class="trgsl-bad">${esc(redact(out.error.message))} ${esc(out.error.recovery ?? "")}</p><p>${esc(L("bulk.nothing"))}</p>`);
}

export { SHARED_PACKS, packCollection };
