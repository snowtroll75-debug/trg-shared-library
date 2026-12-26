/**
 * Playtest feedback on an entry, and (for an Administrator) its review for an official sourcebook.
 *
 * Feedback and review records live in their own files in the library, beside the entry and never inside it.
 * The sourcebook review ends in two downloaded files for a person to act on; nothing here writes to an official
 * repository, module or compendium.
 */
import { MODULE_ID } from "./constants.mjs";
import { services, sharedPack } from "./foundry.mjs";
import { remoteView, allowed, packLabel } from "./local.mjs";
import { getSetting } from "./settings.mjs";
import { FACETS } from "./facets.mjs";
import { FEEDBACK_FIELDS, RECOMMENDATIONS, REVIEW_STAGES } from "./publish.mjs";
import { DESTINATIONS, checklist, duplicatesOf, exportPackage, integrationProposal, packageNames, stageAllowed, statusOf } from "./promotion.mjs";
import { classifyDependencies } from "./dependencies.mjs";
import { redact } from "./log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TRGSL.review.${key}`, data) : game.i18n.localize(`TRGSL.review.${key}`));
const day = (iso) => (iso ? new Date(iso).toLocaleDateString() : "");
const STATE_TONE = { ok: "passed", attention: "warning", blocked: "error" }; const STATE_ICON = { ok: "fa-circle-check", attention: "fa-circle-exclamation", blocked: "fa-ban" };
const save = (text, type, name) => (foundry.utils.saveDataToFile ?? globalThis.saveDataToFile)(text, type, name);

/** Official content of the same kind: every compendium that does not belong to the world. Names only. */
async function officialIndex(documentType) {
  const out = [];
  for (const pack of game.packs) {
    if (pack.metadata.packageType === "world" || pack.collection.startsWith("world.") || pack.metadata.type !== documentType) continue;
    const index = await pack.getIndex({ fields: ["type"] });
    for (const row of index) out.push({ name: row.name, documentType, type: row.type ?? null, pack: pack.collection, packLabel: `${pack.metadata.label} — ${game.modules.get(pack.metadata.packageName)?.title ?? game.system.title}`, uuid: row.uuid ?? `Compendium.${pack.collection}.${documentType}.${row._id}` });
  }
  return out;
}

export class ReviewWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["trgsl", "trgsl-validation", "trgsl-review"], tag: "form",
    window: { title: "TRGSL.review.title", icon: "fa-solid fa-comments", resizable: true }, position: { width: 860, height: 700 },
    form: { handler: ReviewWindow.#noSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: { showTab: ReviewWindow.#tab, addFeedback: ReviewWindow.#addFeedback, withdraw: ReviewWindow.#withdraw, markReviewed: ReviewWindow.#markReviewed, saveReview: ReviewWindow.#saveReview, package: ReviewWindow.#package, refresh: ReviewWindow.#refresh, close: ReviewWindow.#close }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/review.hbs`, scrollable: [".trgsl-validation-rows"] } };

  constructor(id, { tab = "feedback", ...options } = {}) { super({ id: `trgsl-review-${id}`, ...options }); this.entryId = id; this.tab = tab; this.busy = true; this.error = null; this.data = null; this.#load(); }
  get title() { return `${L("title")}: ${this.data?.row?.name ?? ""}`; }

  async #load({ force = false } = {}) {
    this.busy = true; if (this.rendered) this.render();
    try {
      const view = await remoteView({ force }); const row = view.index.entries?.[this.entryId]; if (!row) throw new Error(L("gone"));
      const review = view.reviews.get(this.entryId) ?? null; const feedback = view.feedback.filter((f) => f.entry === this.entryId).sort((a, b) => String(b.at).localeCompare(String(a.at)));
      const admin = view.role === "administrator"; let promo = null;
      if (admin) {
        const pack = sharedPack(row.pack); const doc = pack?.index.has(this.entryId) ? await pack.getDocument(this.entryId) : null;
        const entry = await services().publisher.revision(this.entryId, null);
        let validation = null; let dependencies = [];
        if (doc) {
          try { const v = await (await import("./validation-window.mjs")).validateDocument(doc); validation = { status: v.summary.status, open: v.summary.open }; } catch { validation = null; }
          try { const { contextFor } = await import("./actions.mjs"); const { ctx } = await contextFor(); dependencies = classifyDependencies(entry, ctx).rows; } catch { dependencies = []; }
        }
        const automation = (getSetting("automationResults") ?? {})[this.entryId] ?? null;
        const duplicates = duplicatesOf({ name: row.name, documentType: row.documentType, type: row.type }, await officialIndex(row.documentType));
        const assets = (entry.assets ?? []).map((a) => ({ name: a.path.split("/").pop().slice(0, 12) + "…" + (a.role ? ` (${a.role})` : ""), custom: true }));
        const contributors = [...new Set((entry.revisions ?? []).map((r) => r.by).filter(Boolean))];
        const check = checklist({ row: { ...row, id: this.entryId }, review, validation, automation, dependencies, assets, duplicates, feedback, contributors });
        promo = { entry, check, duplicates, downloaded: Boolean(doc) };
      }
      this.data = { view, row: { ...row, id: this.entryId }, review, feedback, admin, promo, canFeedback: allowed("feedback") }; this.error = null;
    } catch (error) { this.error = redact(error.message); }
    this.busy = false; if (this.rendered) this.render(); else this.stale = true;
  }
  _onFirstRender(context, options) { super._onFirstRender?.(context, options); if (this.stale) { this.stale = false; this.render(); } }
  _onRender(context, options) { super._onRender?.(context, options); const title = this.window?.title; if (title) title.textContent = this.title; }

  async _prepareContext() {
    const d = this.data; if (!d) return { loading: this.busy, error: this.error };
    const me = d.view.me; const stage = statusOf(d.row, d.review);
    const feedback = d.feedback.map((f) => ({ ...f, when: day(f.at), stale: f.revision !== d.row.revision, statusLabel: L(`fstatus.${f.status}`), recLabel: f.recommendation !== "none" ? L(`rec.${f.recommendation}`) : "", fields: FEEDBACK_FIELDS.filter((k) => f[k]).map((k) => ({ label: L(`field.${k}`), value: f[k] })), mine: String(f.by).toLowerCase() === me, canWithdraw: f.status === "open" && String(f.by).toLowerCase() === me, canReview: d.admin && f.status === "open", reviewed: f.status === "reviewed" ? L("reviewedBy", { by: f.reviewedBy, date: day(f.reviewedAt), note: f.reviewNote ? ` — ${f.reviewNote}` : "" }) : "" }));
    const promo = d.promo ? {
      items: d.promo.check.items.map((i) => ({ ...i, tone: STATE_TONE[i.state], icon: STATE_ICON[i.state], stateLabel: L(`state.${i.state}`) })), blocked: d.promo.check.blocked, attention: d.promo.check.attention,
      summary: d.promo.check.blocked ? L("sum.blocked", { n: d.promo.check.blocked }) : d.promo.check.attention ? L("sum.attention", { n: d.promo.check.attention }) : L("sum.ready"), tone: d.promo.check.blocked ? "error" : d.promo.check.attention ? "warning" : "passed",
      stages: REVIEW_STAGES.map((s) => ({ key: s, label: L(`stage.${s}`), selected: s === (d.review?.stage ?? "shared") })),
      destinations: [{ key: "", label: L("noDestination") }, ...[...new Set([...DESTINATIONS, d.review?.destination].filter(Boolean))].map((x) => ({ key: x, label: x }))].map((o) => ({ ...o, selected: o.key === (d.review?.destination ?? "") })),
      permConfirmed: Boolean(d.review?.permissions?.confirmed), permNote: d.review?.permissions?.note ?? "", history: (d.review?.history ?? []).slice().reverse().map((h) => ({ ...h, when: day(h.at), stageLabel: L(`stage.${h.stage}`) })), packages: (d.review?.packages ?? []).map((p) => L("packaged", { date: day(p.at), by: p.by, revision: p.revision })), notDownloaded: !d.promo.downloaded
    } : null;
    return {
      loading: this.busy, error: this.error, name: d.row.name, meta: `${packLabel(d.row.pack)} · ${d.row.authorName ?? d.row.author} · ${d.row.version} (${L("revision")} ${d.row.revision})`, stageLabel: L(`stage.${stage}`), destination: d.review?.destination ?? "",
      isFeedback: this.tab === "feedback", isPromotion: this.tab === "promotion", admin: d.admin, feedback, hasFeedback: feedback.length > 0, canFeedback: d.canFeedback, feedbackCount: feedback.length,
      fields: FEEDBACK_FIELDS.map((k) => ({ key: k, label: L(`field.${k}`), hint: L(`hint.${k}`) })), recs: RECOMMENDATIONS.map((r) => ({ key: r, label: L(`rec.${r}`) })), promo
    };
  }

  async #guard(work) { if (this.busy) return; this.busy = true; this.error = null; this.render(); try { await work(); services().state.remoteStale = true; await this.#load({ force: true }); } catch (error) { this.error = redact(error.message) + (error.recovery ? ` ${error.recovery}` : ""); this.busy = false; this.render(); } }
  #form() { return new foundry.applications.ux.FormDataExtended(this.element).object; }

  static async #noSubmit(event) { event?.preventDefault?.(); }
  static async #tab(event, target) { this.tab = target.dataset.tab; this.render(); }
  static async #refresh() { await this.#load({ force: true }); }
  static async #close() { this.close(); }
  static async #addFeedback() { const f = this.#form(); await this.#guard(() => services().publisher.addFeedback(this.entryId, { notes: f["fb.notes"], encounter: f["fb.encounter"], balance: f["fb.balance"], issues: f["fb.issues"], suggestions: f["fb.suggestions"], automation: f["fb.automation"], recommendedEL: f["fb.recommendedEL"], recommendation: f["fb.recommendation"] })); }
  static async #withdraw(event, target) { await this.#guard(() => services().publisher.setFeedbackStatus(this.entryId, target.dataset.id, { status: "withdrawn" })); }
  static async #markReviewed(event, target) {
    const note = await DialogV2.prompt({ window: { title: L("markReviewed") }, classes: ["trgsl", "trgsl-dialog"], content: `<label>${L("reviewNote")} <input type="text" name="note" maxlength="300" autofocus></label>`, ok: { label: L("markReviewed"), callback: (ev, button) => String(button.form.elements.note.value ?? "").trim() || " " }, rejectClose: false });
    if (!note) return;
    await this.#guard(() => services().publisher.setFeedbackStatus(this.entryId, target.dataset.id, { status: "reviewed", note: note.trim() }));
  }
  #reviewFields() { const f = this.#form(); return { stage: f["rv.stage"], destination: f["rv.destination"], permissions: { confirmed: Boolean(f["rv.permConfirmed"]), note: String(f["rv.permNote"] ?? "").trim().slice(0, 500) }, note: String(f["rv.note"] ?? "").trim() }; }
  static async #saveReview() {
    const r = this.#reviewFields(); const ok = stageAllowed(r.stage, this.data.promo.check);
    if (!ok.ok) { this.error = ok.reason; this.render(); return; }
    await this.#guard(() => services().publisher.setReview(this.entryId, r));
  }
  static async #package() {
    const d = this.data; if (!d?.promo) return;
    const r = this.#reviewFields(); const review = { ...(d.review ?? {}), stage: d.review?.stage ?? "shared", destination: r.destination || d.review?.destination || "", permissions: r.permissions, history: d.review?.history ?? [] };
    const generated = new Date().toISOString(); const names = packageNames(d.promo.entry);
    const facets = d.row.facets ?? null; const facts = facets ? (FACETS[facets.kind] ?? []).filter(([k]) => facets[k] !== undefined).map(([k, label]) => ({ label, value: Array.isArray(facets[k]) ? facets[k].join(", ") : String(facets[k]) })) : [];
    const args = { entry: d.promo.entry, review, check: d.promo.check, feedback: d.feedback, duplicates: d.promo.duplicates, generated, facts };
    save(JSON.stringify(exportPackage(args), null, 1), "application/json", names.json);
    save(integrationProposal(args), "text/markdown", names.md);
    ui.notifications.info(L("packagedNote", { json: names.json, md: names.md }));
    // Recording that a package was made is a note in the library's own review file, nothing more.
    await this.#guard(() => services().publisher.setReview(this.entryId, { stage: d.review?.stage ?? "shared", destination: review.destination, permissions: review.permissions, note: L("packageHistory"), packaged: true }));
  }
}

export function openReview(id, options = {}) { const app = new ReviewWindow(id, options); app.render({ force: true }); return app; }
