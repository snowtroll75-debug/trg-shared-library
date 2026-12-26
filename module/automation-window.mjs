/**
 * The automation test window: says exactly what a run will do before it does it, runs it on request, and shows what was seen.
 */
import { MODULE_ID } from "./constants.mjs";
import { AREAS, STATUS } from "./automation.mjs";
import { clearSandbox, runAutomation } from "./automation-live.mjs";
import { redact } from "./log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TRGSL.automation.${key}`, data) : game.i18n.localize(`TRGSL.automation.${key}`));
const ICONS = { verified: "fa-circle-check", partial: "fa-circle-half-stroke", failed: "fa-circle-xmark", unsupported: "fa-ban", untested: "fa-circle-question" };
const TONE = { verified: "passed", partial: "warning", failed: "error", unsupported: "unverified", untested: "unverified" };

export class AutomationWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["trgsl", "trgsl-validation", "trgsl-automation"], tag: "div",
    window: { title: "TRGSL.automation.title", icon: "fa-solid fa-vial-circle-check", resizable: true }, position: { width: 800, height: 660 },
    actions: { run: AutomationWindow.#run, copy: AutomationWindow.#copy, close: AutomationWindow.#close }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/automation.hbs`, scrollable: [".trgsl-validation-rows"] } };

  constructor(doc, options = {}) { super({ id: `trgsl-automation-${doc.id}`, ...options }); this.doc = doc; this.result = null; this.busy = false; this.step = ""; this.error = null; }
  get title() { return `${L("title")}: ${this.doc.name}`; }

  async _prepareContext() {
    const s = this.result?.summary ?? null;
    const row = (t) => ({ ...t, icon: ICONS[t.status], tone: TONE[t.status], statusLabel: L(`status.${t.status}`), asked: t.asked?.length ? t.asked.join("; ") : "" });
    return {
      busy: this.busy, step: this.step, error: this.error, canRun: game.user.isGM && !this.busy, ran: Boolean(s),
      intro: [L("intro.what"), L("intro.sandbox"), L("intro.answers"), L("intro.limits")],
      status: s?.status, statusIcon: s ? ICONS[s.status] : "", tone: s ? TONE[s.status] : "", statusLabel: s ? L(`status.${s.status}`) : "", verdict: s ? L(`verdict.${s.status}`) : "",
      counts: s ? STATUS.filter((k) => s.counts[k]).map((k) => ({ key: k, tone: TONE[k], icon: ICONS[k], n: s.counts[k], label: L(`status.${k}`) })) : [],
      groups: s ? AREAS.map((area) => ({ label: L(`area.${area}`), rows: s.tests.filter((t) => t.area === area).sort((a, b) => STATUS.indexOf(a.status) - STATUS.indexOf(b.status)).map(row) })).filter((g) => g.rows.length) : [],
      stamp: this.result ? L("stamp", { system: this.result.record.system, by: this.result.record.by, date: new Date(this.result.record.at).toLocaleString() }) : ""
    };
  }

  static async #run() {
    if (this.busy || !game.user.isGM) return;
    this.busy = true; this.error = null; this.step = L("starting"); this.render();
    try { this.result = await runAutomation(this.doc, { onProgress: (step) => { this.step = step; const el = this.element?.querySelector("[data-step]"); if (el) el.textContent = step; } }); }
    catch (error) { this.error = redact(error.message); await clearSandbox().catch(() => {}); }
    this.busy = false; this.render();
  }
  static async #copy() {
    const s = this.result?.summary; if (!s) return;
    const lines = [this.title, `${L(`status.${s.status}`)} — ${L("stamp", { system: this.result.record.system, by: this.result.record.by, date: this.result.record.at })}`, ""];
    for (const t of s.tests) lines.push(`[${L(`status.${t.status}`)}] ${t.title}: ${t.evidence || t.detail}${t.asked?.length ? ` (answered: ${t.asked.join("; ")})` : ""}`);
    await game.clipboard.copyPlainText(lines.join("\n")); ui.notifications.info(game.i18n.localize("TRGSL.validation.copied"));
  }
  static async #close() { this.close(); }
}

export function openAutomation(doc) { const app = new AutomationWindow(doc); app.render({ force: true }); return app; }
