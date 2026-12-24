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

  async history(doc) {
    const shared = isSharedPackDoc(doc) ? doc : await sharedDocument(linkOf(doc));
    const e = entryOf(shared);
    if (!e) return ui.notifications.warn(L("action.notLocal"));
    const mine = linkOf(doc)?.revision;
    const rows = [...(e.revisions ?? [])].reverse().map((r) => ({ cells: [esc(r.version), esc(String(r.revision)) + (mine === r.revision ? ` <em>${esc(L("action.yours"))}</em>` : ""), esc(new Date(r.date).toLocaleString()), esc(r.by), esc(r.notes || "–")] }));
    return report(`${L("menu.history")}: ${shared.name}`, `<p>${esc(L("action.historyIntro", { author: e.authorName ?? e.author, n: rows.length }))}</p>${table([L("action.col.version"), L("action.col.revision"), L("action.col.date"), L("action.col.by"), L("action.col.notes")], rows)}`, { width: 720 });
  },

  /** Field-by-field differences between this document (as it would be published) and the shared version. */
  async compare(doc) {
    const link = linkOf(doc); const shared = await sharedDocument(link);
    if (!shared) return ui.notifications.warn(L("action.notLocal"));
    const e = entryOf(shared);
    const mine = sanitise(Object.assign(doc.toObject(), { _id: doc.id }), { documentType: doc.documentName, keepFlagScopes: [...environment().modules.values()].filter((m) => m.active && m.trg).map((m) => m.id), gmNotes: getSetting("includeGmNotes"), self: { pack: link.pack, id: link.id }, live: liveState(doc) }).document;
    const theirs = clone(shared.toObject()); delete theirs._id; delete theirs.ownership; delete theirs.folder; delete theirs.sort; if (theirs.flags) delete theirs.flags[MODULE_ID];
    localiseImages(mine, doc.documentName, new Set());
    const flat = (o) => { const out = new Map(); const byId = (arr) => arr.every((x) => x && typeof x === "object" && x._id); const go = (v, p) => { if (Array.isArray(v)) { if (byId(v) && v.length) v.forEach((x) => go(x, `${p}[${x.name ?? x._id}]`)); else out.set(p, canonical(v)); } else if (v && typeof v === "object") { for (const k of Object.keys(v)) go(v[k], p ? `${p}.${k}` : k); } else out.set(p, v); }; go(o, ""); return out; };
    const a = flat(mine); const b = flat(theirs); const diffs = [];
    const skip = (k) => /(^|\.)(_stats|img|src|icon|ownership|folder|sort|_id)(\.|$)/.test(k) || /\.total$/.test(k);
    for (const k of new Set([...a.keys(), ...b.keys()])) { if (skip(k)) continue; const x = a.get(k); const y = b.get(k); if (String(x ?? "") !== String(y ?? "")) diffs.push({ k, x, y }); }
    const short = (v) => esc(String(v ?? "–").slice(0, 80));
    const rows = diffs.slice(0, 150).map((d) => ({ cells: [`<span class="trgsl-path">${esc(d.k)}</span>`, short(d.x), short(d.y)] }));
    const head = `<p>${esc(L("action.compareIntro", { name: shared.name, version: e.version, revision: e.revision, yours: link.revision ?? "?" }))}</p>`;
    return report(`${L("menu.compare")}: ${doc.name}`, diffs.length ? `${head}<p>${esc(L("action.compareCount", { n: diffs.length }))}</p>${table([L("action.col.field"), L("action.col.yours"), L("action.col.shared")], rows)}` : `${head}<p class="trgsl-ok">${esc(L("action.compareSame"))}</p>`, { width: 820 });
  },

  async disconnect(doc) {
    const yes = await DialogV2.confirm({ window: { title: L("menu.disconnect") }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${esc(L("action.disconnectAsk", { name: doc.name }))}</p>`, rejectClose: false });
    if (!yes) return null;
    await doc.update({ [`flags.${MODULE_ID}.link`]: null }, { render: false, trgSharedLibrarySync: true });
    return ui.notifications.info(L("action.disconnected", { name: doc.name }));
  },

  async syncEntry(doc) { const e = entryOf(doc); if (e?.id) await runSync({ filter: { ids: [e.id] }, includeHeld: true }); }
};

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
