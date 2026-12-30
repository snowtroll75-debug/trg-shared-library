/**
 * TRG Prime – Shared Library: the central window. Fourteen areas in three groups, one layout:
 * each area is a short introduction, optional figures, a toolbar and one or more tables whose rows
 * carry their own actions. All text is escaped by the template; nothing here builds HTML.
 */
import { MODULE_ID, SHARED_PACKS, packCollection } from "./constants.mjs";
import { SETTINGS, getSetting, setSetting } from "./settings.mjs";
import { connectionStatus, library } from "./library.mjs";
import { testConnection } from "./github.mjs";
import { describeChanges } from "./sync.mjs";
import { dependentsOf } from "./publish.mjs";
import { ROLE_LABEL } from "./roles.mjs";
import { services, runSync, cancelSync, checkForChanges, processQueue, onStateChange, sharedPack, linkOf } from "./foundry.mjs";
import { remoteView, allowed, favourites, toggleFavourite, linkedWorldDocuments, importRevision, packLabel } from "./local.mjs";
import { log, redact } from "./log.mjs";
import { statusOf } from "./promotion.mjs";
import { available, dropSearch, emptyQuery, isActive, loadSearch, saveSearch, search, SORTS } from "./search.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TRGSL.dash.${key}`, data) : game.i18n.localize(`TRGSL.dash.${key}`));
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "short", timeStyle: "short" }) : "–");
const day = (iso) => (iso ? new Date(iso).toLocaleDateString() : "–");
export const AREAS = Object.freeze([
  { group: "content", keys: ["dashboard", "browse", "mine", "recent", "favourites"] },
  { group: "review", keys: ["updates", "pending", "proposals", "conflicts", "dependencies", "sourcebook"] },
  { group: "operations", keys: ["history", "contributors", "diagnostics", "settings"] }
]);
const ICONS = { sourcebook: "fa-book-open", dashboard: "fa-gauge", browse: "fa-magnifying-glass", mine: "fa-user-pen", recent: "fa-clock", favourites: "fa-star", updates: "fa-arrows-rotate", pending: "fa-hourglass-half", proposals: "fa-paper-plane", conflicts: "fa-code-compare", dependencies: "fa-diagram-project", history: "fa-clock-rotate-left", contributors: "fa-users", diagnostics: "fa-stethoscope", settings: "fa-gear" };
const SETTING_KEYS = ["autoSync", "syncMinutes", "downloadNew", "applyApprovedUpdates", "downloadArtwork", "dependencyChecks", "validation", "localDeletion", "includeGmNotes", "loginCheck", "notifications", "debug"];
const op = (key, id, extra = {}) => ({ op: key, id, label: L(`op.${key}`), icon: OP_ICONS[key] ?? "fa-circle", ...extra });
const OP_ICONS = { feedback: "fa-comments", promote: "fa-book-open", open: "fa-eye", import: "fa-file-import", favourite: "fa-star", history: "fa-clock-rotate-left", download: "fa-cloud-arrow-down", update: "fa-arrows-rotate", updateLocal: "fa-file-arrow-down", resolve: "fa-code-compare", archive: "fa-box-archive", deprecate: "fa-ban", reinstate: "fa-rotate-left", restoreArchived: "fa-box-open", deleteForever: "fa-trash", review: "fa-eye", dropQueued: "fa-trash", publishDraft: "fa-cloud-arrow-up", discardDraft: "fa-eraser", editContributor: "fa-user-pen", openDoc: "fa-up-right-from-square", recheck: "fa-rotate" };

export class Dashboard extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "trgsl-dashboard", classes: ["trgsl", "trgsl-dashboard"],
    window: { title: "TRGSL.library.title", icon: "fa-solid fa-book-atlas", resizable: true }, position: { width: 980, height: 680 },
    actions: { area: Dashboard.#area, row: Dashboard.#row, tool: Dashboard.#tool }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/dashboard.hbs`, scrollable: [".trgsl-dash-main", ".trgsl-dash-nav"] } };

  area = "dashboard"; status = null; local = new Map(); view = null; filter = emptyQuery(); savedName = ""; test = null; #stop = null; #pending = false; #reloading = false; #late = false;

  async _preFirstRender(context, options) { await super._preFirstRender?.(context, options); this.#stop = onStateChange(() => { const st = services().state; if (st.remoteStale && !st.progress && !this.#reloading) this.reload(); else this.refresh(); }); this.reload(); }
  /** The library may finish loading before the window has finished opening (a cached view, or GitHub refusing at once): draw it once it has. */
  async _onFirstRender(context, options) { await super._onFirstRender?.(context, options); if (this.#late) { this.#late = false; setTimeout(() => { if (this.element?.isConnected) this.render(); }, 0); } }
  refresh() { if (!this.rendered) { this.#late = true; return; } if (this.#pending) return; this.#pending = true; setTimeout(() => { this.#pending = false; if (this.rendered) this.render(); }, 30); } // a timer, not an animation frame: frames stop while the window is in the background
  /** Read the connection, this world's shared compendia and the library again. */
  async reload({ force = false } = {}) {
    if (this.#reloading) return; this.#reloading = true;
    try { await this.#reload(force); } finally { this.#reloading = false; }
    this.refresh();
  }
  async #reload(force) {
    this.status = await connectionStatus({ probe: false }).catch(() => ({ state: "offline" }));
    this.local = await services().packs.localIndex().catch(() => new Map());
    this.view = await remoteView({ force });
    // The last synchronisation could not reach GitHub although the browser thinks it is online: say so rather than "Connected".
    if (this.status.state === "connected" && services().state.lastResult?.stoppedCode === "github.offline") this.status = { ...this.status, state: "offline" };
    if (this.status.state === "connected" && !this.view.ok) this.status = { ...this.status, state: /reached/.test(this.view.error ?? "") ? "offline" : "problem" };
    if (this.view.ok) await checkForChanges();
  }

  // ---- shared row builders -------------------------------------------------------------------
  #entries() { return Object.entries(this.view?.index?.entries ?? {}).map(([id, r]) => ({ id, ...r })); }
  #entryRow(e, { ops = null } = {}) {
    const here = this.local.has(e.id); const fav = favourites().has(e.id); const archived = e.status === "archived";
    const badges = [archived ? L("badge.archived") : null, e.status === "deprecated" ? L("badge.deprecated") : null, !here && !archived ? L("badge.notHere") : null, e.parent ? L("badge.variant") : null].filter(Boolean).join(" · ");
    const mine = String(e.owner ?? "").toLowerCase() === this.view.me;
    const standard = archived ? [allowed("restoreArchived", e) ? op("restoreArchived", e.id) : null, allowed("deleteForever") ? op("deleteForever", e.id) : null]
      : [op("open", e.id), here ? op("import", e.id) : op("download", e.id), op("favourite", e.id, { on: fav }), op("history", e.id)];
    return { id: e.id, bad: archived, cells: [e.name, packLabel(e.pack), e.level ?? "–", e.authorName ?? e.author, e.version, day(e.updated), badges], tip: e.description || (e.tags ?? []).join(", "), ops: (ops ? ops(e, { here, mine, archived }) : standard).filter(Boolean) };
  }
  get #entryColumns() { return [L("col.name"), L("col.category"), L("col.level"), L("col.author"), L("col.version"), L("col.updated"), L("col.status")]; }

  // ---- the areas -----------------------------------------------------------------------------
  #build() {
    const s = services(); const st = s.state; const v = this.view ?? { index: { entries: {} }, proposals: [], contributors: new Map(), administrators: [] }; const all = this.#entries(); const live = all.filter((e) => e.status !== "archived");
    const plan = st.lastCheck?.plan ?? null; const queue = s.queue.list(); const history = getSetting("syncHistory") ?? [];
    const linked = linkedWorldDocuments(); const latest = (id) => { const a = v.index.entries?.[id]?.revision ?? null; const b = this.local.get(id)?.revision ?? null; return a == null ? b : b == null ? a : Math.max(a, b); };
    const behind = linked.filter((x) => x.link && latest(x.link.id) != null && latest(x.link.id) > x.link.revision);
    const conflicts = behind.filter((x) => x.link.role !== "copy"); const copiesBehind = behind.filter((x) => x.link.role === "copy");
    const unresolved = [...this.local.entries()].filter(([, e]) => e.unresolved > 0);
    const incoming = v.proposals.filter((p) => p.status === "pending" && String(p.by).toLowerCase() !== v.me && allowed("decideProposal", v.index.entries?.[p.entry]));
    const myProposals = v.proposals.filter((p) => String(p.by).toLowerCase() === v.me);
    const counts = { updates: (plan?.changes ?? 0) + (plan?.pending ?? 0) + copiesBehind.length, pending: queue.length + linked.filter((x) => x.draft).length, proposals: incoming.length, conflicts: conflicts.length + queue.filter((q) => q.needsReview).length, dependencies: unresolved.length };
    const out = { intro: L(`intro.${this.area}`), cards: null, toolbar: [], tables: [], filter: null, lines: null, settings: null, counts };
    const tool = (key, extra = {}) => ({ op: key, label: L(`tool.${key}`), icon: extra.icon ?? "fa-circle", ...extra });
    const fav = favourites(); const localIds = new Set(this.local.keys()); const context = { favourites: fav, local: localIds, packLabel };
    const byUpdated = (a, b) => String(b.updated ?? "").localeCompare(String(a.updated ?? ""));

    switch (this.area) {
      case "dashboard": {
        const n = (pred) => live.filter(pred).length; const people = new Set([...v.administrators, ...v.contributors.keys(), ...live.map((e) => String(e.author).toLowerCase())]);
        out.cards = [[L("card.documents"), live.length], [L("card.creatures"), n((e) => e.pack === "bestiary")], [L("card.pcs"), n((e) => e.pack === "pcs")], [L("card.npcs"), n((e) => e.pack === "npcs" || e.pack === "merchants")], [L("card.items"), n((e) => e.documentType === "Item" && e.type !== "spell")], [L("card.spells"), n((e) => e.type === "spell")], [L("card.scenes"), n((e) => e.documentType === "Scene")], [L("card.macros"), n((e) => e.documentType === "Macro")], [L("card.contributors"), people.size]].map(([label, value]) => ({ label, value }));
        out.lines = [
          { label: L("line.connection"), value: game.i18n.localize(`TRGSL.library.state.${this.status?.state ?? "checking"}`), ok: this.status?.state === "connected" },
          { label: L("line.role"), value: v.ok ? ROLE_LABEL[v.role] : "–", ok: true },
          { label: L("line.lastSync"), value: when(history.find((h) => h.ok)?.at), ok: true },
          { label: L("line.pendingUpdates"), value: counts.updates, ok: counts.updates === 0, area: "updates" },
          { label: L("line.conflicts"), value: counts.conflicts, ok: counts.conflicts === 0, area: "conflicts" },
          { label: L("line.missing"), value: counts.dependencies, ok: counts.dependencies === 0, area: "dependencies" },
          { label: L("line.proposals"), value: counts.proposals, ok: counts.proposals === 0, area: "proposals" },
          { label: L("line.queue"), value: counts.pending, ok: counts.pending === 0, area: "pending" }
        ];
        out.tables.push({ title: L("table.recent"), columns: this.#entryColumns, rows: [...live].sort(byUpdated).slice(0, 8).map((e) => this.#entryRow(e)), empty: L("empty.library") });
        break;
      }
      case "browse": {
        const q = this.filter; const a = available(live, q.kind); const saved = getSetting("savedSearches") ?? [];
        const sel = (name, value, options, any) => ({ name, value, options: [{ key: "", label: any }, ...options].map((o) => ({ ...o, selected: String(o.key) === String(value ?? "") })) });
        const plain = (values) => values.map((v) => ({ key: v, label: v }));
        // Only filters with something to choose between are offered.
        const general = [
          sel("q.pack", q.pack, SHARED_PACKS.filter((p) => live.some((e) => e.pack === p.key)).map((p) => ({ key: p.key, label: p.label.replace(/^Shared /, "") })), L("filter.allCategories")),
          sel("q.status", q.status, ["here", "notHere", "variant", "deprecated", "archived"].map((k) => ({ key: k, label: L(`filter.status.${k}`) })), L("filter.status.any")),
          a.general.authors.length > 1 ? sel("q.author", q.author, plain(a.general.authors), L("filter.anyAuthor")) : null,
          a.general.sources.length ? sel("q.source", q.source, plain(a.general.sources), L("filter.anySource")) : null,
          a.general.tags.length ? sel("q.tag", q.tag, plain(a.general.tags), L("filter.anyTag")) : null,
          a.general.requires.length ? sel("q.requires", q.requires, a.general.requires.map((id) => ({ key: id, label: game.modules.get(id)?.title ?? id })), L("filter.anyModule")) : null,
          a.general.validation.length > 1 || q.validation ? sel("q.validation", q.validation, a.general.validation.map((v) => ({ key: v, label: v === "none" ? L("filter.notValidated") : game.i18n.localize(`TRGSL.validation.severity.${v}`) })), L("filter.anyValidation")) : null,
          a.kinds.length ? sel("q.kind", q.kind, a.kinds.map((k) => ({ key: k, label: L(`filter.kind.${k}`) })), L("filter.anyKind")) : null
        ].filter(Boolean);
        const facets = a.facets.map((f) => { const cur = q.facets[f.key] ?? {}; return { ...f, isNumber: f.type === "number", isList: f.type === "list", isText: f.type === "text", isFlag: f.type === "flag", minValue: cur.min ?? "", maxValue: cur.max ?? "", value: cur.value ?? "", hint: f.type === "number" ? `${f.min}–${f.max}` : "", options: f.type === "list" ? [{ key: "", label: L("filter.any") }, ...f.options.map((o) => ({ key: o, label: o }))].map((o) => ({ ...o, selected: o.key === (cur.value ?? "") })) : f.type === "flag" ? [["", L("filter.any")], ["yes", L("filter.yes")], ["no", L("filter.no")]].map(([key, label]) => ({ key, label, selected: key === (cur.value ?? "") })) : [] }; });
        out.filter = { text: q.text, general, facets, favourite: q.favourite, from: q.from, to: q.to, active: isActive(q),
          sorts: SORTS.map((k) => ({ key: k, label: L(`filter.sort.${k}`), selected: k === q.sort })), desc: q.dir === "desc",
          saved: saved.map((x) => ({ name: x.name, selected: x.name === this.savedName })), hasSaved: saved.length > 0, savedName: this.savedName };
        const found = search(all, q, context);
        out.tables.push({ title: L("table.found", { n: found.length, total: live.length }), columns: this.#entryColumns, rows: found.slice(0, 300).map((e) => this.#entryRow(e)), empty: L("empty.search") });
        break;
      }
      case "mine": {
        const mine = all.filter((e) => String(e.owner ?? e.author).toLowerCase() === v.me).sort(byUpdated);
        const source = (id) => linked.find((x) => x.link?.id === id && x.link.role !== "copy")?.doc ?? null;
        out.tables.push({ title: L("table.mine", { n: mine.length }), columns: this.#entryColumns, empty: L("empty.mine"), rows: mine.map((e) => this.#entryRow(e, { ops: (x, { here, archived }) => archived ? [op("restoreArchived", x.id), allowed("deleteForever") ? op("deleteForever", x.id) : null] : [source(x.id) ? op("update", x.id) : null, here ? op("open", x.id) : op("download", x.id), op("history", x.id), x.status === "deprecated" ? op("reinstate", x.id) : op("deprecate", x.id), op("archive", x.id)] })) });
        break;
      }
      case "recent": {
        const since = Date.now() - 30 * 86400000; const recent = live.filter((e) => Date.parse(e.created ?? e.updated ?? 0) >= since).sort((a, b) => String(b.created ?? b.updated).localeCompare(String(a.created ?? a.updated)));
        out.tables.push({ title: L("table.recentAdditions", { n: recent.length }), columns: this.#entryColumns, rows: recent.slice(0, 200).map((e) => this.#entryRow(e)), empty: L("empty.recent") });
        break;
      }
      case "favourites": {
        const fav = favourites(); const rows = all.filter((e) => fav.has(e.id)).sort((a, b) => a.name.localeCompare(b.name));
        out.tables.push({ title: L("table.favourites", { n: rows.length }), columns: this.#entryColumns, rows: rows.map((e) => this.#entryRow(e)), empty: L("empty.favourites") });
        break;
      }
      case "updates": {
        out.toolbar.push(tool("syncAll", { icon: "fa-rotate", primary: true, disabled: Boolean(st.progress) }), tool("check", { icon: "fa-magnifying-glass" }));
        const name = (e) => v.index.entries?.[e.id]?.name ?? this.local.get(e.id)?.name ?? e.id;
        const row = (kind) => (e) => ({ id: e.id, cells: [L(`kind.${kind}`), name(e), packLabel(e.pack), v.index.entries?.[e.id]?.version ?? ""], ops: [op("history", e.id)] });
        const waiting = plan ? [...plan.add.map(row("new")), ...plan.heldNew.map(row("heldNew")), ...plan.update.map(row("update")), ...plan.heldUpdates.map(row("heldUpdate")), ...plan.remove.map(row("remove")), ...plan.archived.map(row("archived"))] : [];
        out.tables.push({ title: `${L("table.waiting")}${plan ? ` — ${describeChanges({ added: [...plan.add, ...plan.heldNew], updated: [...plan.update, ...plan.heldUpdates], removed: plan.remove }) || L("empty.upToDate")}` : ""}`, columns: [L("col.change"), L("col.name"), L("col.category"), L("col.version")], rows: waiting, empty: st.lastCheck?.error ?? L("empty.upToDate") });
        out.tables.push({ title: L("table.copiesBehind"), columns: [L("col.name"), L("col.yourRevision"), L("col.libraryRevision"), L("col.kind")], empty: L("empty.copies"), rows: copiesBehind.map(({ doc, link }) => ({ id: doc.uuid, cells: [doc.name, link.revision, latest(link.id), L("badge.copy")], ops: [op("updateLocal", doc.uuid), op("openDoc", doc.uuid)] })) });
        const last = st.lastResult;
        if (last) out.tables.push({ title: `${L("table.lastRun")} ${when(last.at)} — ${last.stopped ?? last.summary ?? L("empty.nothingNew")}`, columns: [L("col.change"), L("col.name"), L("col.category"), L("col.detail")], empty: L("empty.nothingNew"), rows: [...last.added.map((e) => ({ cells: [L("kind.new"), e.name, packLabel(e.pack), e.version] })), ...last.updated.map((e) => ({ cells: [L("kind.update"), e.name, packLabel(e.pack), e.version] })), ...last.removed.map((e) => ({ cells: [L("kind.remove"), e.name, packLabel(e.pack), ""] })), ...last.failed.map((f) => ({ bad: true, cells: [L("kind.failed"), f.path, packLabel(f.pack), f.reason] }))] });
        break;
      }
      case "pending": {
        out.toolbar.push(tool("retryQueue", { icon: "fa-cloud-arrow-up", primary: true, disabled: !queue.length }));
        out.tables.push({ title: L("table.queue"), columns: [L("col.name"), L("col.change"), L("col.queued"), L("col.detail")], empty: L("empty.queue"), rows: queue.map((q) => ({ id: q.uuid, bad: q.needsReview, cells: [q.name, `${game.i18n.localize(`TRGSL.publish.mode.${q.mode}`)} · ${packLabel(q.pack)}`, when(q.queuedAt), q.lastError ?? L("waitingConnection")], ops: [op("openDoc", q.uuid), op("dropQueued", q.uuid)] })) });
        out.tables.push({ title: L("table.drafts"), columns: [L("col.name"), L("col.category"), L("col.saved")], empty: L("empty.drafts"), rows: linked.filter((x) => x.draft).map(({ doc, draft }) => ({ id: doc.uuid, cells: [doc.name, packLabel(draft.pack), when(draft.savedAt)], ops: [op("publishDraft", doc.uuid), op("discardDraft", doc.uuid)] })) });
        break;
      }
      case "sourcebook": {
        // Where each entry stands on the way to a sourcebook. Everyone sees it; only an Administrator can change a status.
        const reviews = v.reviews ?? new Map(); const fb = v.feedback ?? []; const admin = v.role === "administrator";
        const rows = live.filter((e) => reviews.has(e.id) || fb.some((f) => f.entry === e.id)).sort((a, b) => a.name.localeCompare(b.name)).map((e) => { const r = reviews.get(e.id); const mine = fb.filter((f) => f.entry === e.id && f.status !== "withdrawn");
          return { id: e.id, cells: [e.name, packLabel(e.pack), game.i18n.localize(`TRGSL.review.stage.${statusOf(e, r)}`), r?.destination ?? "", `${mine.filter((f) => f.status === "open").length} / ${mine.length}`], ops: [op("open", e.id), op("feedback", e.id), admin ? op("promote", e.id) : null].filter(Boolean) }; });
        out.tables.push({ title: L("table.sourcebook"), columns: [L("col.name"), L("col.category"), L("col.stage"), L("col.destination"), L("col.feedback")], rows, empty: L("empty.sourcebook") });
        break;
      }
      case "proposals": {
        const row = (p) => ({ id: `${p.entry}/${p.id}`, bad: p.status === "rejected", cells: [p.name, p.byName, when(p.date), game.i18n.localize(`TRGSL.proposal.status.${p.status}`), p.notes || p.reason || ""], ops: [op("review", `${p.entry}/${p.id}`)] });
        const cols = [L("col.entry"), L("col.by"), L("col.when"), L("col.status"), L("col.notes")];
        out.tables.push({ title: L("table.incoming", { n: incoming.length }), columns: cols, rows: incoming.map(row), empty: L("empty.incoming") });
        out.tables.push({ title: L("table.myProposals"), columns: cols, rows: myProposals.sort((a, b) => String(b.date).localeCompare(String(a.date))).map(row), empty: L("empty.myProposals") });
        const others = v.proposals.filter((p) => !incoming.includes(p) && !myProposals.includes(p));
        if (others.length) out.tables.push({ title: L("table.otherProposals"), columns: cols, rows: others.map(row), empty: "" });
        break;
      }
      case "conflicts": {
        out.tables.push({ title: L("table.conflicts"), columns: [L("col.name"), L("col.yourRevision"), L("col.libraryRevision"), L("col.by")], empty: L("empty.conflicts"), rows: conflicts.map(({ doc, link }) => ({ id: doc.uuid, bad: true, cells: [doc.name, link.revision, latest(link.id), v.index.entries?.[link.id]?.updatedBy ?? ""], ops: [op("resolve", doc.uuid), op("openDoc", doc.uuid)] })) });
        out.tables.push({ title: L("table.queueConflicts"), columns: [L("col.name"), L("col.detail")], empty: L("empty.queueConflicts"), rows: queue.filter((q) => q.needsReview).map((q) => ({ id: q.uuid, bad: true, cells: [q.name, q.lastError ?? ""], ops: [op("resolve", q.uuid), op("dropQueued", q.uuid)] })) });
        break;
      }
      case "dependencies": {
        const last = st.lastResult?.unresolvedList ?? [];
        out.tables.push({ title: L("table.unresolved", { n: unresolved.length }), columns: [L("col.name"), L("col.category"), L("col.count"), L("col.detail")], empty: L("empty.dependencies"), rows: unresolved.map(([id, e]) => ({ id, bad: true, cells: [e.name, packLabel(e.pack), e.unresolved, (last.find((u) => u.id === id)?.rows ?? []).map((r) => `${r.label}: ${r.note}`).join(" · ")], ops: [op("recheck", id), op("open", id)] })) });
        break;
      }
      case "history": {
        out.tables.push({ title: L("table.publications"), columns: [L("col.when"), L("col.name"), L("col.version"), L("col.by"), L("col.status")], empty: L("empty.library"), rows: [...all].sort(byUpdated).slice(0, 60).map((e) => ({ id: e.id, cells: [when(e.updated), e.name, e.version, e.updatedBy ?? e.author, e.status === "published" ? "" : L(`badge.${e.status}`)], ops: [op("history", e.id)] })) });
        out.tables.push({ title: L("table.sync"), columns: [L("col.when"), L("col.job"), L("col.by"), L("col.result"), L("col.time")], empty: L("empty.history"), rows: history.map((h) => ({ bad: !h.ok, cells: [when(h.at), game.i18n.localize(`TRGSL.library.job.${h.kind}`), h.by, `+${h.added} · ~${h.updated} · −${h.removed}${h.failed ? ` · ${h.failed} ${L("failedShort")}` : ""}${h.note ? ` — ${h.note}` : ""}`, h.ms != null ? `${(h.ms / 1000).toFixed(1)} s` : "–"] })) });
        break;
      }
      case "contributors": {
        if (allowed("manageContributors")) out.toolbar.push(tool("addContributor", { icon: "fa-user-plus", primary: true }));
        const people = new Map();
        const person = (login) => { const key = String(login ?? "").toLowerCase(); if (!key) return null; if (!people.has(key)) people.set(key, { login: key, name: v.contributors.get(key)?.name ?? key, role: null, active: v.contributors.get(key)?.active !== false, entries: 0, last: null }); return people.get(key); };
        for (const a of v.administrators) person(a); for (const k of v.contributors.keys()) person(k);
        for (const e of all) { const p = person(e.owner ?? e.author); if (p) { p.entries += 1; if (!p.last || String(e.updated) > p.last) p.last = e.updated; if (!v.contributors.has(p.login) && e.authorName) p.name = e.authorName; } }
        out.tables.push({ title: L("table.contributors", { n: people.size }), columns: [L("col.account"), L("col.displayName"), L("col.role"), L("col.entries"), L("col.lastPublication")], empty: L("empty.contributors"), rows: [...people.values()].map((p) => { const role = v.administrators.includes(p.login) ? "administrator" : v.contributors.get(p.login)?.role && p.active ? v.contributors.get(p.login).role : "viewer"; return { id: p.login, bad: !p.active, cells: [p.login + (p.login === v.me ? ` ${L("you")}` : ""), p.name, ROLE_LABEL[role] + (p.active ? "" : ` ${L("inactive")}`), p.entries, when(p.last)], ops: allowed("manageContributors") ? [op("editContributor", p.login)] : [] }; }) });
        out.note = L("note.contributors");
        break;
      }
      case "diagnostics": {
        out.toolbar.push(tool("runTest", { icon: "fa-plug-circle-check", primary: true }), tool("copyDiagnostics", { icon: "fa-copy" }), tool("releaseLock", { icon: "fa-lock-open" }), tool("redownload", { icon: "fa-cloud-arrow-down" }), tool("setup", { icon: "fa-wand-magic-sparkles" }));
        const d = this.diagnostics();
        out.lines = [[L("diag.module"), d.module], [L("diag.foundry"), d.foundry], [L("diag.system"), d.system], [L("diag.account"), d.account], [L("diag.role"), d.role], [L("diag.repository"), d.repository], [L("diag.requests"), d.requests], [L("diag.rate"), d.rate], [L("diag.lock"), d.lock], [L("diag.local"), d.local], [L("diag.remote"), d.remote]].map(([label, value]) => ({ label, value, ok: true }));
        if (this.test) out.tables.push({ title: L("table.connection"), columns: [L("col.check"), L("col.result")], empty: "", rows: this.test.steps.map((x) => ({ bad: !x.ok, cells: [x.label, `${x.detail} ${x.recovery ?? ""}`] })) });
        out.tables.push({ title: L("table.log"), columns: [L("col.when"), L("col.level"), L("col.message")], empty: L("empty.log"), rows: log.history().slice(-40).reverse().map((l) => ({ bad: l.level === "error" || l.level === "warn", cells: [when(l.time), l.level, l.line] })) });
        break;
      }
      case "settings": {
        out.toolbar.push(tool("setup", { icon: "fa-wand-magic-sparkles" }));
        out.settings = SETTING_KEYS.map((key) => { const def = SETTINGS.find((x) => x.key === key); return { key, name: game.i18n.localize(`TRGSL.setting.${key}.name`), hint: game.i18n.localize(`TRGSL.setting.${key}.hint`), isNumber: def.type === "Number", value: getSetting(key), min: def.range?.min, max: def.range?.max, step: def.range?.step }; });
        break;
      }
      default: break;
    }
    return out;
  }

  diagnostics() {
    const s = services(); const session = s.auth.session(); const lock = getSetting("jobLock"); const rate = s.github.rate;
    return { module: game.modules.get(MODULE_ID).version, foundry: `${game.release?.generation}.${game.release?.build}`, system: `${game.system.id} ${game.system.version}`, account: session.login ?? "–", role: this.view?.ok ? ROLE_LABEL[this.view.role] : "–", repository: `${getSetting("repoOwner")}/${getSetting("repoName")} (${getSetting("repoBranch")})`, requests: s.github.requests, rate: rate.remaining != null ? `${rate.remaining} / ${rate.limit}` : "–", lock: lock?.owner ? `${lock.by} — ${when(new Date(lock.at).toISOString())}` : L("diag.noLock"), local: this.local.size, remote: Object.keys(this.view?.index?.entries ?? {}).length };
  }

  async _prepareContext() {
    const st = services().state; const built = this.#build(); const session = library().auth.session(); const state = this.status?.state ?? "checking";
    const progress = st.progress ? { ...st.progress, percent: st.progress.total ? Math.round((st.progress.done / st.progress.total) * 100) : 0 } : null;
    return {
      ...built, area: this.area, title: L(`area.${this.area}`),
      groups: AREAS.map((g) => ({ label: L(`group.${g.group}`), items: g.keys.map((k) => ({ key: k, label: L(`area.${k}`), icon: ICONS[k], active: k === this.area, count: built.counts[k] || null })) })),
      state, stateLabel: game.i18n.localize(`TRGSL.library.state.${state}`), stateOk: state === "connected", login: session.login, role: this.view?.ok ? ROLE_LABEL[this.view.role] : "", repo: `${getSetting("repoOwner")}/${getSetting("repoName")}`,
      viewError: this.view && !this.view.ok ? `${this.view.error} ${this.view.stale ? L("showingCached") : ""}` : null, loading: !this.view, progress, running: Boolean(progress)
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this.element.dataset.trgslBound) return;
    this.element.dataset.trgslBound = "true";
    this.element.addEventListener("input", (event) => { const t = event.target; if (t?.name !== "q.text") return; this.filter.text = t.value; clearTimeout(this.typing); this.typing = setTimeout(async () => { await this.render(); const box = this.element.querySelector('[name="q.text"]'); if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } }, 250); });
    this.element.addEventListener("change", async (event) => {
      const t = event.target; if (!t?.name) return;
      if (t.name === "q.saved") { const q = loadSearch(getSetting("savedSearches") ?? [], t.value); this.savedName = q ? t.value : ""; if (q) this.filter = q; this.render(); }
      else if (t.name.startsWith("q.f.")) { const [, , key, part] = t.name.split("."); const f = { ...(this.filter.facets[key] ?? {}) }; f[part] = t.value; if (!f.min && !f.max && !f.value) delete this.filter.facets[key]; else this.filter.facets[key] = f; this.render(); }
      else if (t.name.startsWith("q.")) { const key = t.name.slice(2); if (key === "text") return; this.filter[key] = t.type === "checkbox" ? t.checked : t.value; if (key === "kind") this.filter.facets = {}; this.render(); }
      else if (t.name.startsWith("setting.")) { const key = t.name.slice(8); const def = SETTINGS.find((x) => x.key === key); const value = def.type === "Number" ? Math.min(def.range?.max ?? 1e9, Math.max(def.range?.min ?? 0, Number(t.value) || def.default)) : t.checked; await setSetting(key, value); ui.notifications.info(L("settingSaved", { name: game.i18n.localize(`TRGSL.setting.${key}.name`) })); }
    });
  }

  static async #area(event, target) { this.area = target.dataset.key; this.render(); }

  static async #tool(event, target) {
    const key = target.dataset.op; const A = () => import("./actions.mjs");
    try {
      if (key === "syncAll") { await runSync({ includeHeld: true, kind: "manual" }); await this.reload({ force: true }); }
      else if (key === "check") { await this.reload({ force: true }); if (!services().state.lastCheck?.plan) ui.notifications.warn(game.i18n.localize("TRGSL.library.cannotCheck")); }
      else if (key === "cancel") cancelSync();
      else if (key === "clearFilters") { this.filter = emptyQuery(); this.savedName = ""; this.render(); }
      else if (key === "sortDir") { this.filter.dir = this.filter.dir === "desc" ? "asc" : "desc"; this.render(); }
      else if (key === "deleteSearch") { if (this.savedName) { await setSetting("savedSearches", dropSearch(getSetting("savedSearches") ?? [], this.savedName)); this.savedName = ""; this.render(); } }
      else if (key === "saveSearch") {
        const name = await foundry.applications.api.DialogV2.prompt({ window: { title: L("filter.saveTitle") }, classes: ["trgsl", "trgsl-dialog"], content: `<label>${L("filter.saveName")} <input type="text" name="name" maxlength="60" value="${foundry.utils.escapeHTML(this.savedName)}" autofocus></label>`, ok: { label: L("filter.save"), callback: (ev, button) => String(button.form.elements.name.value ?? "").trim() }, rejectClose: false });
        if (name) { await setSetting("savedSearches", saveSearch(getSetting("savedSearches") ?? [], name, this.filter)); this.savedName = name; this.render(); }
      }
      else if (key === "retryQueue") { const s = services(); for (const q of s.queue.list()) if (q.needsReview) await s.queue.add({ ...q, needsReview: false }); await processQueue(); await this.reload({ force: true }); }
      else if (key === "addContributor") { if (await (await A()).editContributor(null)) await this.reload({ force: true }); }
      else if (key === "runTest") { this.test = await testConnection(library().github); this.status = await connectionStatus({ probe: true }); this.render(); }
      else if (key === "copyDiagnostics") { const text = redact(JSON.stringify({ ...this.diagnostics(), state: this.status?.state, test: this.test?.steps?.map((x) => [x.label, x.ok, x.detail]), log: log.history().slice(-60) }, null, 1)); if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(text); else await navigator.clipboard?.writeText(text); ui.notifications.info(L("copied")); }
      else if (key === "releaseLock") { await setSetting("jobLock", {}); ui.notifications.info(L("lockReleased")); this.render(); }
      else if (key === "redownload") { await runSync({ filter: { force: true }, includeHeld: true, kind: "manual" }); await this.reload({ force: true }); }
      else if (key === "setup") (await import("./wizard.mjs")).openSetupWizard();
    } catch (error) { console.error(error); ui.notifications.error(redact(error.message)); }
  }

  static async #row(event, target) {
    const key = target.dataset.op; const id = target.dataset.id; const A = await import("./actions.mjs"); const v = this.view; const row = v?.index?.entries?.[id];
    const shared = async () => { const e = this.local.get(id); const pack = e ? sharedPack(e.pack) : null; return pack ? pack.getDocument(id) : null; };
    const world = async () => fromUuid(id).catch(() => null);
    try {
      switch (key) {
        case "open": (await import("./preview-window.mjs")).openPreview(id); break;
        case "download": await runSync({ filter: { ids: [id] }, includeHeld: true, kind: "manual" }); await this.reload(); break;
        case "recheck": await runSync({ filter: { ids: [id], force: true }, includeHeld: true, kind: "manual" }); await this.reload(); break;
        case "import": { const doc = await shared(); if (doc) await A.runAction("import", doc); break; }
        case "favourite": await toggleFavourite(id); this.render(); break;
        case "feedback": (await import("./review-window.mjs")).openReview(id, { tab: "feedback" }); break;
        case "promote": (await import("./review-window.mjs")).openReview(id, { tab: "promotion" }); break;
        case "history": { const doc = await shared(); if (doc) await A.runAction("history", doc); else if (row) { const full = await services().publisher.revision(id, null); await A.showHistory({ id, name: full.name, revisions: full.revisions, authorName: full.author.name ?? full.author.login, owner: full.owner }); } await this.reload({ force: true }); break; }
        case "update": { const doc = linkedWorldDocuments().find((x) => x.link?.id === id && x.link.role !== "copy")?.doc; if (doc) A.runAction("update", doc); break; }
        case "updateLocal": { const doc = await world(); if (doc) A.runAction("updateLocal", doc); break; }
        case "resolve": { const doc = await world(); if (doc && linkOf(doc)) A.runAction("resolve", doc); break; }
        case "openDoc": (await world())?.sheet.render({ force: true }); break;
        case "archive": if (await A.archiveEntry(id)) await this.reload({ force: true }); break;
        case "deprecate": case "reinstate": if (await A.deprecateEntry(id)) await this.reload({ force: true }); break;
        case "restoreArchived": if (await A.restoreArchivedEntry(id, row?.name ?? id)) await this.reload({ force: true }); break;
        case "deleteForever": if (await A.deleteEntryForever(id)) await this.reload({ force: true }); break;
        case "review": { const [entry, pid] = id.split("/"); const header = v.proposals.find((p) => p.entry === entry && p.id === pid); if (header && await A.reviewProposal(header)) await this.reload({ force: true }); break; }
        case "dropQueued": await services().queue.remove(id); this.render(); break;
        case "publishDraft": { const doc = await world(); if (doc) A.runAction(linkOf(doc)?.role === "source" ? "update" : "publish", doc); break; }
        case "discardDraft": { const doc = await world(); if (doc) { await doc.update({ [`flags.${MODULE_ID}.draft`]: null }, { render: false, trgSharedLibrarySync: true }); this.render(); } break; }
        case "editContributor": { const c = v.contributors.get(id); const role = v.administrators.includes(id) ? "administrator" : c?.role ?? "viewer"; if (await A.editContributor({ login: id, name: c?.name ?? id, role, active: c?.active !== false })) await this.reload({ force: true }); break; }
        default: break;
      }
    } catch (error) { console.error(error); ui.notifications.error(`${redact(error.message)} ${error.recovery ?? ""}`); }
  }

  async close(options) { this.#stop?.(); this.#stop = null; return super.close(options); }
}

let open = null;
export function openDashboard(area = null) {
  if (!game.user.isGM) return null;
  if (!open) { open = new Dashboard(); open.addEventListener?.("close", () => { open = null; }, { once: true }); }
  if (area) open.area = area;
  open.render({ force: true });
  return open;
}
void dependentsOf; void importRevision; void packCollection;
