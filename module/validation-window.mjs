/**
 * The validation report for one document: a verdict, every finding with where it is, what is there, what was
 * expected and why, a Retest button, and (for a Gamesmaster) a way to mark a Warning or Error as intended homebrew.
 * It never changes the document's statistics: a suggested correction is words, to be carried out by hand.
 */
import { MODULE_ID } from "./constants.mjs";
import { AREAS, canAcknowledge, gate, SEVERITY_ORDER } from "./validation.mjs";
import { acknowledgementsFor, setLocalAcks, validateData, validationEnabled } from "./validate-live.mjs";
import { entryOf, isSharedPackDoc } from "./links.mjs";
import { classifyDependencies } from "./dependencies.mjs";
import { redact } from "./log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TRGSL.validation.${key}`, data) : game.i18n.localize(`TRGSL.validation.${key}`));
const ICONS = { passed: "fa-circle-check", information: "fa-circle-info", unverified: "fa-circle-question", warning: "fa-triangle-exclamation", error: "fa-circle-xmark", critical: "fa-ban" };
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const requireRows = (classified) => classified.rows.filter((r) => r.kind === "module" || r.kind === "system").map((r) => ({ label: r.label, status: r.status, note: r.note ?? "" }));

/**
 * What to validate for a document, and the publication checks that go with it.
 * A world document is validated as it would be published (so temporary conditions, GM notes and world state are already out);
 * a document in a shared compendium is validated as it stands.
 */
export async function subjectFor(doc) {
  const { dryBuild, contextFor } = await import("./actions.mjs");
  const publication = []; const pub = (check, severity, title, extra = {}) => publication.push({ check, severity, title, location: extra.location ?? "", current: extra.current ?? null, expected: null, explanation: extra.explanation ?? "", suggestion: extra.suggestion ?? "", reference: "" });
  if (isSharedPackDoc(doc)) {
    const entry = entryOf(doc); const data = doc.toObject(); if (data.flags) delete data.flags[MODULE_ID];
    let requires = [];
    try { const { ctx } = await contextFor(); requires = requireRows(classifyDependencies(entry, ctx)); } catch { requires = []; }
    return { data, documentName: doc.documentName, requires, publication, entry, shared: true };
  }
  try {
    const b = await dryBuild(doc);
    pub("format", "passed", L("pub.format"), { location: L("pub.size", { kb: Math.max(1, Math.round(b.text.length / 1024)) }) });
    for (const i of b.issues) pub("artwork", "warning", i.text, { current: i.value, location: L("pub.artwork") });
    for (const w of b.report.worldLinks) pub("worldLink", "warning", L("pub.worldLink"), { current: w.ref, location: w.path ?? "", explanation: L("pub.worldLinkWhy"), suggestion: L("pub.worldLinkFix") });
    if (b.report.scripts) pub("scripts", "information", L("pub.scripts", { n: b.report.scripts }));
    if (b.report.removedEffects.length) pub("tempEffects", "information", L("pub.tempEffects", { n: b.report.removedEffects.length }), { current: b.report.removedEffects.map((e) => e.name).join(", ") });
    if (b.report.privateFields.length) pub("private", "information", L("pub.private", { n: b.report.privateFields.length }));
    const { ctx } = await contextFor(new Set(b.entry.assets.map((a) => a.sha256)));
    return { data: b.entry.document, documentName: doc.documentName, requires: requireRows(classifyDependencies(b.entry, ctx)), publication, entry: null, shared: false };
  } catch (error) {
    // It cannot be turned into an entry. Validate what is there, and say why it cannot be published.
    pub("format", "error", L("pub.cannot"), { current: redact(error.message), suggestion: error.recovery ?? "" });
    return { data: doc.toObject(), documentName: doc.documentName, requires: [], publication, entry: null, shared: false };
  }
}

export async function validateDocument(doc) {
  const subject = await subjectFor(doc);
  const result = validateData(subject.data, { documentName: subject.documentName, requires: subject.requires, publication: subject.publication, acknowledged: acknowledgementsFor(doc, subject.entry) });
  return { ...result, subject };
}

/**
 * Before a shared document is brought into the world by the module's own Import: refuse unusable content, ask about Errors.
 * @returns {Promise<boolean>} whether to go on
 */
export async function checkBeforeUse(doc) {
  if (!validationEnabled()) return true;
  const { summary } = await validateDocument(doc); const g = gate(summary);
  if (!g.allow) {
    const first = summary.findings.find((f) => f.severity === "critical");
    await DialogV2.prompt({ window: { title: L("blockedTitle"), icon: "fa-solid fa-ban" }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${esc(L("blocked", { name: doc.name }))}</p><p class="trgsl-bad">${esc(first?.title ?? "")}</p><p class="trgsl-note">${esc(first?.explanation ?? "")}</p>`, rejectClose: false });
    return false;
  }
  if (!g.confirm) return true;
  const errors = summary.findings.filter((f) => f.severity === "error" && !f.acknowledged);
  return Boolean(await DialogV2.confirm({ window: { title: L("confirmTitle"), icon: "fa-solid fa-circle-xmark" }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${esc(L("confirm", { name: doc.name, n: errors.length }))}</p><ul>${errors.slice(0, 6).map((f) => `<li>${esc(f.title)}</li>`).join("")}</ul>`, rejectClose: false }));
}

export class ValidationWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["trgsl", "trgsl-validation"], tag: "form",
    window: { title: "TRGSL.validation.title", icon: "fa-solid fa-clipboard-check", resizable: true }, position: { width: 820, height: 660 },
    form: { handler: ValidationWindow.#noSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: { retest: ValidationWindow.#retest, togglePassed: ValidationWindow.#togglePassed, acknowledge: ValidationWindow.#acknowledge, withdraw: ValidationWindow.#withdraw, copy: ValidationWindow.#copy, close: ValidationWindow.#close }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/validation.hbs`, scrollable: [".trgsl-validation-rows"] } };

  constructor(doc, options = {}) { super({ id: `trgsl-validation-${doc.id}`, ...options }); this.doc = doc; this.result = null; this.busy = true; this.error = null; this.showPassed = false; this.#run(); }
  get title() { return `${L("title")}: ${this.doc.name}`; }

  async #run() {
    this.busy = true; if (this.rendered) this.render();
    try { this.result = await validateDocument(this.doc); this.error = null; } catch (error) { this.error = redact(error.message); }
    this.busy = false; if (this.rendered) this.render(); else this.stale = true;
  }
  _onFirstRender(context, options) { super._onFirstRender?.(context, options); if (this.stale) { this.stale = false; this.render(); } }

  async _prepareContext() {
    const r = this.result; if (!r) return { loading: this.busy, error: this.error };
    const s = r.summary; const canAck = game.user.isGM;
    const row = (f) => ({ ...f, icon: ICONS[f.severity], severityLabel: L(`severity.${f.severity}`), current: f.current === null || f.current === undefined ? "" : String(f.current), expected: f.expected === null || f.expected === undefined ? "" : String(f.expected),
      canAcknowledge: canAck && canAcknowledge(f) && !f.acknowledged, ack: f.acknowledged ? L("acknowledgedBy", { by: f.acknowledged.by, date: String(f.acknowledged.at ?? "").slice(0, 10), note: f.acknowledged.note ? ` — ${f.acknowledged.note}` : "" }) : "", canWithdraw: canAck && Boolean(f.acknowledged) });
    const visible = s.findings.filter((f) => this.showPassed || f.severity !== "passed");
    const groups = AREAS.map((area) => ({ area, label: L(`area.${area}`), rows: visible.filter((f) => f.area === area).sort((a, b) => SEVERITY_ORDER.indexOf(b.severity) - SEVERITY_ORDER.indexOf(a.severity)).map(row) })).filter((g) => g.rows.length);
    const g = gate(s);
    return {
      loading: this.busy, error: this.error, groups, status: s.status, statusIcon: ICONS[s.status], statusLabel: L(`severity.${s.status}`),
      verdict: !g.allow ? L("verdict.critical") : g.confirm ? L("verdict.error", { n: g.errors }) : s.status === "warning" ? L("verdict.warning", { n: s.open }) : s.status === "unverified" ? L("verdict.unverified") : L("verdict.ok"),
      counts: SEVERITY_ORDER.slice().reverse().filter((k) => s.counts[k]).map((k) => ({ key: k, icon: ICONS[k], n: s.counts[k], label: L(`severity.${k}`) })),
      acknowledged: s.acknowledged, passed: s.counts.passed, showPassed: this.showPassed,
      environment: L("environment", { system: r.record.system ?? "?", codex: r.record.codex ?? L("noCodex") }), shared: r.subject.shared, scope: L(r.subject.shared ? "scopeShared" : "scopeWorld")
    };
  }

  #finding(target) { const id = target.closest("[data-finding]")?.dataset.finding; return this.result?.summary.findings.find((f) => f.id === id) ?? null; }
  async #store(list) {
    if (this.result.subject.shared) await setLocalAcks(this.result.subject.entry.id, list.filter((a) => !a.published));
    else await this.doc.update({ [`flags.${MODULE_ID}.validation`]: { acknowledged: list } }, { render: false, trgSharedLibrarySync: true });
  }
  #mine() { return this.result.subject.shared ? [...((game.settings.get(MODULE_ID, "validationAcks") ?? {})[this.result.subject.entry.id] ?? [])] : [...(this.doc.flags?.[MODULE_ID]?.validation?.acknowledged ?? [])]; }

  static async #noSubmit(event) { event?.preventDefault?.(); }
  static async #retest() { await this.#run(); }
  static async #togglePassed() { this.showPassed = !this.showPassed; this.render(); }
  static async #close() { this.close(); }
  static async #acknowledge(event, target) {
    const f = this.#finding(target); if (!f || !game.user.isGM) return;
    const note = await DialogV2.prompt({ window: { title: L("ackTitle") }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${esc(f.title)}</p><p class="trgsl-note">${esc(L("ackWhy"))}</p><label>${esc(L("ackNote"))} <input type="text" name="note" maxlength="200" autofocus></label>`, ok: { label: L("ackConfirm"), callback: (ev, button) => String(button.form.elements.note.value ?? "").trim() || " " }, rejectClose: false });
    if (!note) return;
    const session = game.modules.get(MODULE_ID)?.api?.session?.() ?? {};
    await this.#store([...this.#mine().filter((a) => a.id !== f.id), { id: f.id, title: f.title, severity: f.severity, by: session.login ?? game.user.name, at: new Date().toISOString(), note: note.trim() }]);
    await this.#run();
  }
  static async #withdraw(event, target) {
    const f = this.#finding(target); if (!f || !game.user.isGM) return;
    const mine = this.#mine(); if (!mine.some((a) => a.id === f.id)) { ui.notifications.info(L("ackPublished")); return; }
    await this.#store(mine.filter((a) => a.id !== f.id)); await this.#run();
  }
  static async #copy() {
    const s = this.result.summary; const lines = [`${this.title}`, `${L(`severity.${s.status}`)} — ${L("environment", { system: this.result.record.system ?? "?", codex: this.result.record.codex ?? L("noCodex") })}`, ""];
    for (const f of s.findings) lines.push(`[${L(`severity.${f.severity}`)}${f.acknowledged ? `, ${L("acknowledged")}` : ""}] ${f.title}${f.location ? ` (${f.location})` : ""}${f.current !== null && f.current !== "" ? ` | ${L("col.current")}: ${f.current}` : ""}${f.expected !== null && f.expected !== "" ? ` | ${L("col.expected")}: ${f.expected}` : ""}${f.reference ? ` | ${f.reference}` : ""}`);
    await game.clipboard.copyPlainText(lines.join("\n")); ui.notifications.info(L("copied"));
  }
}

export function openValidation(doc) { const app = new ValidationWindow(doc); app.render({ force: true }); return app; }
