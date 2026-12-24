/**
 * Original / yours / the library's, side by side. Used for two things:
 *  - "updateLocal": bring a world document up to the library's revision, with a preview;
 *  - "conflict": you changed a document that someone else has since updated in the library.
 * Nothing is applied until a button is pressed, and anything that could break mechanics (an
 * embedded item added or removed, a list, a picture) needs its own decision.
 */
import { MODULE_ID } from "./constants.mjs";
import { threeWay, applyChoices, defaultChoice } from "./diff.mjs";
import { services, publishDocuments, linkOf } from "./foundry.mjs";
import { threeVersions, applyToDocument, afterLibraryChange } from "./local.mjs";
import { redact } from "./log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TRGSL.merge.${key}`, data) : game.i18n.localize(`TRGSL.merge.${key}`));

export class MergeWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["trgsl", "trgsl-merge"], tag: "form",
    window: { title: "TRGSL.merge.title", icon: "fa-solid fa-code-compare", resizable: true }, position: { width: 900, height: 640 },
    form: { handler: MergeWindow.#noSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: { keepRemote: MergeWindow.#keepRemote, retainLocal: MergeWindow.#retainLocal, mergeCompatible: MergeWindow.#mergeCompatible, apply: MergeWindow.#apply, variant: MergeWindow.#variant, propose: MergeWindow.#propose, cancel: MergeWindow.#cancel, allRemote: MergeWindow.#allRemote }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/merge.hbs`, scrollable: [".trgsl-merge-rows"] } };

  constructor(doc, mode, options = {}) { super({ id: `trgsl-merge-${doc.id}`, ...options }); this.doc = doc; this.mode = mode; this.choices = {}; this.versions = null; this.result = null; this.busy = "loading"; this.error = null; this.message = null; this.#load(); }
  get title() { return `${L(this.mode === "conflict" ? "titleConflict" : "titleUpdate")}: ${this.doc.name}`; }

  async #load() {
    try {
      this.versions = await threeVersions(this.doc);
      const v = this.versions;
      this.result = threeWay((v.base ?? v.remote).document, v.local, v.remote.document);
      this.error = null;
    } catch (error) { this.error = `${redact(error.message)} ${error.recovery ?? ""}`.trim(); }
    this.busy = ""; if (this.rendered) this.render(); else this.stale = true;
  }

  #choice(r) { return this.choices[r.key] ?? defaultChoice(r); }

  async _prepareContext() {
    this.stale = false;
    const v = this.versions; const t = this.result; const conflict = this.mode === "conflict";
    const rows = (t?.rows ?? []).filter((r) => r.kind !== "both").map((r) => { const c = this.#choice(r); return { key: r.key, label: r.label, base: r.text.base.slice(0, 140), local: r.text.local.slice(0, 140), remote: r.text.remote.slice(0, 140), kind: r.kind, kindLabel: L(`kind.${r.kind}`), structural: r.structural, isLocal: c === "local", isRemote: c === "remote", undecided: c === "undecided", conflict: r.kind === "conflict" }; });
    const undecided = rows.filter((r) => r.undecided).length;
    return {
      mode: this.mode, conflict, loading: this.busy === "loading", busy: this.busy, error: this.error, message: this.message, name: this.doc.name,
      intro: v ? L(conflict ? "introConflict" : "introUpdate", { yours: v.link.revision, theirs: v.remote.revision, version: v.remote.version, by: v.remote.updatedBy ?? v.remote.author.login }) : "",
      upToDate: Boolean(v) && !conflict && v.remote.revision === v.link.revision && rows.filter((r) => r.kind !== "local").length === 0,
      noBase: Boolean(v?.noBase), rows, hasRows: rows.length > 0, undecided, counts: t ? L("counts", { remote: t.remote, local: t.local, conflicts: t.conflicts }) : "",
      canPublish: conflict && Boolean(v) && (v.mine || ["editor", "administrator"].includes(v.role)), canApply: Boolean(t) && !this.busy
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this.stale) { this.stale = false; queueMicrotask(() => this.render()); }
    if (this.element.dataset.trgslBound) return;
    this.element.dataset.trgslBound = "true";
    this.element.addEventListener("change", (event) => { const t = event.target; if (t?.name?.startsWith("pick.")) { this.choices[t.name.slice(5)] = t.value; this.message = null; this.render(); } });
  }

  static async #noSubmit(event) { event?.preventDefault?.(); }
  static async #cancel() { this.close(); }
  static async #allRemote() { for (const r of this.result.rows) if (r.kind !== "both") this.choices[r.key] = "remote"; this.message = null; this.render(); }
  static async #mergeCompatible() {
    for (const r of this.result.rows) { const d = defaultChoice(r); if (d !== "undecided") this.choices[r.key] = d; else if (!this.choices[r.key]) delete this.choices[r.key]; }
    const left = this.result.rows.filter((r) => this.#choice(r) === "undecided").length;
    this.message = left ? L("needDecisions", { n: left }) : L("readyToApply"); this.render();
  }

  async #confirm(text) { return DialogV2.confirm({ window: { title: this.title }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${text}</p>`, rejectClose: false }); }
  async #run(label, fn) {
    if (this.busy) return; this.busy = label; this.error = null; this.render();
    try { await fn(); } catch (error) { this.error = `${redact(error.message)} ${error.recovery ?? ""}`.trim(); console.error(error); }
    this.busy = ""; if (this.rendered) this.render();
  }

  /** Take the library's revision whole. Your changes to this document are replaced (a backup is written first). */
  static async #keepRemote() {
    if (!(await this.#confirm(L("confirmKeepRemote", { name: this.doc.name })))) return;
    await this.#run("applying", async () => {
      const v = this.versions; const out = await applyToDocument(this.doc, v.remote.document, { link: { revision: v.remote.revision, version: v.remote.version, checksum: v.remote.checksum } });
      ui.notifications.info(L("doneLocal", { name: this.doc.name, version: v.remote.version, backup: out.backup })); this.close();
    });
  }

  /** Apply the choices to the world document; in a conflict, then publish the result on top of the library's revision. */
  static async #apply() {
    const merged = applyChoices(this.versions.localRaw, this.versions.remote.document, this.result.rows, this.choices);
    if (merged.undecided.length) { this.message = L("needDecisions", { n: merged.undecided.length }); this.render(); return; }
    await this.#run("applying", async () => {
      const v = this.versions; const publish = this.mode === "conflict";
      const out = await applyToDocument(this.doc, merged.document, { link: { revision: v.remote.revision, version: v.remote.version, ...(publish ? {} : { checksum: v.remote.checksum }) } });
      if (!publish) { ui.notifications.info(L("doneLocal", { name: this.doc.name, version: v.remote.version, backup: out.backup })); this.close(); return; }
      const link = linkOf(this.doc);
      const sent = await publishDocuments([{ doc: this.doc, pack: link.pack, mode: "update", id: link.id, baseRevision: v.remote.revision, meta: { notes: L("noteMerged", { revision: v.remote.revision }), bump: "minor" }, options: {} }]);
      if (!sent.ok && !sent.queued) throw sent.error;
      ui.notifications.info(L(sent.queued ? "doneQueued" : "donePublished", { name: this.doc.name })); this.close();
    });
  }

  /** Publish your version over the library's newer revision. Explicit, and the replaced revision is kept in the history. */
  static async #retainLocal() {
    if (!(await this.#confirm(L("confirmRetainLocal", { name: this.doc.name, revision: this.versions.remote.revision })))) return;
    await this.#run("publishing", async () => {
      const v = this.versions; const link = linkOf(this.doc);
      const sent = await publishDocuments([{ doc: this.doc, pack: link.pack, mode: "update", id: link.id, baseRevision: v.remote.revision, force: true, meta: { notes: L("noteRetained", { revision: v.remote.revision }), bump: "minor" }, options: {} }]);
      if (!sent.ok && !sent.queued) throw sent.error;
      ui.notifications.info(L(sent.queued ? "doneQueued" : "donePublished", { name: this.doc.name })); this.close();
    });
  }
  static async #variant() { (await import("./publish-dialog.mjs")).openPublishDialog(this.doc, "variant"); this.close(); }
  static async #propose() { (await import("./publish-dialog.mjs")).openPublishDialog(this.doc, "propose"); this.close(); }
}

const open = new Map();
export function openMergeWindow(doc, mode = "updateLocal") {
  if (!game.user.isGM) return null;
  const key = `${doc.uuid}:${mode}`; let app = open.get(key);
  if (!app) { app = new MergeWindow(doc, mode); open.set(key, app); app.addEventListener?.("close", () => open.delete(key), { once: true }); }
  app.render({ force: true }); return app;
}
void services; void afterLibraryChange;
