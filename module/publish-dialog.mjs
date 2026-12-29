/** The publishing window: what will be shared, with what options, and a preview of everything to be uploaded. */
import { MODULE_ID } from "./constants.mjs";
import { getSetting } from "./settings.mjs";
import { newSharedId } from "./ids.mjs";
import { packsFor, parseAssetPath } from "./schema.mjs";
import { buildPublication, bumpVersion, findSameName, DEFAULT_OPTIONS } from "./publish.mjs";
import { classifyDependencies, STATUS_LABEL } from "./dependencies.mjs";
import { services, environment, linkOf, liveMeta, liveState, publishDocuments, proposeUpdate, readLocalFile } from "./foundry.mjs";
import { sha256Hex } from "./ids.mjs";
import { log, redact } from "./log.mjs";
import { isCarried } from "./links.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const OPTION_KEYS = ["portrait", "token", "icons", "otherArt", "embeddedItems", "effects", "spells", "abilities", "associated", "gmNotes", "dependencies"];
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export class PublishDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["trgsl", "trgsl-publish"], tag: "form",
    window: { title: "TRGSL.publish.title", icon: "fa-solid fa-cloud-arrow-up", resizable: true },
    position: { width: 860, height: 680 },
    form: { handler: PublishDialog.#noSubmit, submitOnChange: false, closeOnSubmit: false },
    actions: { publish: PublishDialog.#publish, saveDraft: PublishDialog.#saveDraft, cancel: PublishDialog.#cancel, refresh: PublishDialog.#refresh, resolve: PublishDialog.#resolve, switchMode: PublishDialog.#switchMode, validation: PublishDialog.#validation }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/publish.hbs`, scrollable: [".trgsl-publish-form", ".trgsl-publish-preview"] } };

  /** @param {Document} doc  @param {"new"|"update"|"variant"|"propose"} mode */
  constructor(doc, mode = "new", options = {}) {
    super({ id: `trgsl-publish-${doc.id}`, ...options });
    this.doc = doc; this.mode = mode; this.link = linkOf(doc);
    const draft = doc.flags?.[MODULE_ID]?.draft ?? null;
    const source = doc.toObject();
    this.packs = packsFor(doc.documentName, doc.type, source);
    const facts = liveMeta(doc);
    this.values = {
      pack: ((mode === "update" || mode === "propose") && this.link?.pack) || draft?.pack || this.packs[0]?.key,
      description: draft?.meta?.description ?? "", source: draft?.meta?.source ?? String(source.system?.source ?? ""), tags: draft?.meta?.tags ?? "", notes: draft?.meta?.notes ?? "", bump: draft?.meta?.bump ?? "patch",
      options: { ...DEFAULT_OPTIONS, gmNotes: getSetting("includeGmNotes"), ...(draft?.options ?? {}) }
    };
    this.facts = facts; this.sharedId = mode === "update" || mode === "propose" ? this.link?.id : newSharedId();
    this.preview = null; this.remote = null; this.remoteError = null; this.busy = "loading"; this.error = null; this.fileCache = new Map();
    this.#load();
  }

  get title() { return `${game.i18n.localize(`TRGSL.publish.mode.${this.mode}`)}: ${this.doc.name}`; }

  async #load() {
    const s = services();
    try { this.remote = await s.publisher.remote(); this.remoteError = null; }
    catch (error) { this.remote = null; this.remoteError = { text: error.message, recovery: error.recovery ?? "" }; }
    this.localAssets = await s.assets.list(); this.localShared = new Set((await s.packs.localIndex()).keys());
    if ((this.mode === "update" || this.mode === "propose") && this.remote) {
      const where = this.remote.entries.get(this.sharedId);
      try { this.previous = where ? await s.github.json(where.path, this.remote.head) : null; } catch { this.previous = null; }
      if (this.previous && !this.values.descriptionTouched && !this.values.description) { this.values.description = this.previous.meta?.description ?? ""; this.values.tags = (this.previous.meta?.tags ?? []).join(", "); this.values.source = this.previous.meta?.source || this.values.source; }
    }
    await this.#build();
  }

  async #build() {
    const s = services(); this.busy = "preview"; this.#redraw();
    try {
      const read = async (path) => { if (!this.fileCache.has(path)) this.fileCache.set(path, await readLocalFile(path)); return this.fileCache.get(path); };
      const source = this.doc.toObject(); source._id = this.doc.id;
      const session = s.auth.session();
      this.preview = await buildPublication({
        source, documentType: this.doc.documentName, pack: this.values.pack, id: this.sharedId, mode: this.mode === "propose" ? "update" : this.mode, previous: this.mode === "update" || this.mode === "propose" ? this.previous ?? null : null,
        parent: this.mode === "variant" && this.link ? { id: this.link.id, revision: this.link.revision, version: this.link.version } : null,
        meta: { ...this.facts, description: this.values.description, source: this.values.source, tags: this.values.tags, notes: this.values.notes, bump: this.values.bump },
        options: this.values.options, live: liveState(this.doc), author: { login: session.login, name: getSetting("contributorName") || session.name || session.login },
        context: { ...s.publisher.context, system: s.publisher.context.system, modules: s.publisher.context.modules, sharedFor: s.publisher.context.sharedFor, repository: s.publisher.context.repository },
        io: { read, hash: (b) => sha256Hex(b) }, existingAssets: this.remote?.assets ?? new Map()
      });
      this.error = null;
    } catch (error) { this.preview = null; this.error = redact(error.message); log.debug(`preview failed: ${error.message}`); }
    this.busy = ""; this.#redraw();
  }

  /** Draw again now, or as soon as the first drawing has finished: the preview can be ready before the window is. */
  #redraw() { if (this.rendered) this.render(); else this.stale = true; }

  async _prepareContext() {
    this.stale = false;
    const s = services(); const session = s.auth.session(); const p = this.preview; const env = environment();
    const warnings = []; const notes = []; let rows = []; let files = []; let blocked = null;
    if (this.remoteError) warnings.push({ text: `${game.i18n.localize("TRGSL.publish.warn.offline")} ${this.remoteError.text}` });
    const role = this.remote?.role ?? null; let offer = null; const mineRemote = this.previous ? (this.previous.owner ?? this.previous.author.login).toLowerCase() === String(session.login ?? "").toLowerCase() : false;
    if (role === "viewer") blocked = game.i18n.localize("TRGSL.publish.blocked.viewer");
    else if (this.mode === "update" || this.mode === "propose") {
      if (this.remote && !this.previous) blocked = game.i18n.localize("TRGSL.publish.blocked.gone");
      else if (this.mode === "update" && this.previous && !mineRemote && !["editor", "administrator"].includes(role)) { blocked = game.i18n.format("TRGSL.publish.blocked.notOwner", { name: this.previous.author.name ?? this.previous.author.login }); offer = "propose"; }
      else if (this.mode === "update" && this.previous && this.link && this.previous.revision !== this.link.revision) { blocked = game.i18n.format("TRGSL.publish.blocked.stale", { theirs: this.previous.revision, yours: this.link.revision }); offer = "resolve"; }
    }
    if (p) {
      const included = new Set(p.uploads.map((u) => parseAssetPath(u.path).sha256));
      const c = classifyDependencies(p.entry, { system: env.system, modules: env.modules, hasCompendium: env.hasCompendium, localShared: this.localShared ?? new Set(), libraryShared: new Set(this.remote?.entries.keys() ?? []), localAssets: this.localAssets ?? new Set(), libraryAssets: new Set(this.remote?.assets.keys() ?? []), included });
      rows = c.rows.filter((r) => !(r.kind === "compendium" && r.embedded && r.status === "installed")).map((r) => ({ label: r.label, status: r.status, statusLabel: STATUS_LABEL[r.status], note: r.note, bad: ["missing", "incompatible", "unresolved"].includes(r.status) }));
      const embeddedOk = c.rows.filter((r) => r.kind === "compendium" && r.embedded && r.status === "installed").length;
      if (embeddedOk) notes.push(game.i18n.format("TRGSL.publish.note.embedded", { n: embeddedOk }));
      files = [{ path: p.path, size: kb(p.text.length), what: game.i18n.localize("TRGSL.publish.file.entry") }, ...p.uploads.map((u) => ({ path: u.path, size: kb(u.bytes.length), what: game.i18n.localize("TRGSL.publish.file.art") }))];
      const reused = p.entry.assets.length - p.uploads.length; if (reused > 0) notes.push(game.i18n.format("TRGSL.publish.note.reused", { n: reused }));
      for (const i of p.issues) warnings.push({ text: `${i.text} (${i.value})` });
      for (const r of c.rows.filter((x) => x.status === "missing" || x.status === "incompatible")) warnings.push({ text: `${STATUS_LABEL[r.status]}: ${r.label}. ${r.note}` });
      for (const w of p.report.worldLinks) warnings.push({ text: game.i18n.format("TRGSL.publish.warn.worldLink", { ref: w.ref }) });
      if (p.report.privateKept.length) warnings.push({ text: game.i18n.format("TRGSL.publish.warn.gmNotes", { n: p.report.privateKept.length }) });
      if (p.report.playerOwned || this.doc.type === "character") warnings.push({ text: game.i18n.localize("TRGSL.publish.warn.playerOwned") });
      if (p.report.scripts) warnings.push({ text: game.i18n.format("TRGSL.publish.warn.scripts", { n: p.report.scripts }) });
      const same = findSameName(this.remote?.index?.entries, { name: p.entry.name, type: p.entry.type, id: this.sharedId });
      for (const d of same) warnings.push({ text: game.i18n.format("TRGSL.publish.warn.sameName", { name: d.name, author: d.author, version: d.version }) });
      try {
        const live = await import("./validate-live.mjs");
        if (live.validationEnabled()) {
          const v = live.validateData(p.entry.document, { documentName: this.doc.documentName, acknowledged: live.acknowledgementsFor(this.doc) });
          this.validation = { status: v.summary.status, usable: v.summary.usable, errors: v.summary.findings.filter((f) => f.severity === "error" && !f.acknowledged).length, first: v.summary.findings.find((f) => f.severity === "critical")?.title ?? "" };
        } else this.validation = null;
      } catch { this.validation = null; }
      if (this.validation && !this.validation.usable && !blocked) blocked = `${game.i18n.localize("TRGSL.validation.publishBlocked")} ${this.validation.first}`;
      const sc = p.report.scene; const F = (key, data) => game.i18n.format(key, data);
      if (sc) {
        if (sc.tokens) notes.push(F("TRGSL.publish.note.sceneTokens", { n: sc.tokens }));
        if (sc.regions.length) notes.push(F("TRGSL.publish.note.sceneRegions", { list: sc.regions.join(", ") }));
        if (sc.cleared.length) notes.push(F("TRGSL.publish.note.sceneCleared", {}));
        for (const b of sc.behaviours) warnings.push({ text: F("TRGSL.publish.warn.sceneBehaviour", { region: b.region, type: b.type }) });
        if (sc.sounds.length) warnings.push({ text: F("TRGSL.publish.warn.sceneSounds", { list: sc.sounds.join(", ") }) });
        if (sc.media.length) warnings.push({ text: F("TRGSL.publish.warn.sceneMedia", { list: sc.media.join(", ") }) });
      }
      if (p.report.macro?.type === "script") warnings.push({ text: F("TRGSL.publish.warn.macroScript", { lines: p.report.macro.lines }) });
      if (p.report.macro && p.report.worldLinks.length) warnings.push({ text: F("TRGSL.publish.warn.macroWorld", { list: [...new Set(p.report.worldLinks.map((w) => w.ref))].slice(0, 6).join(", ") }) });
      if (p.report.privateFields.length) notes.push(game.i18n.format("TRGSL.publish.note.private", { n: p.report.privateFields.length }));
      if (p.report.droppedFlags.length) notes.push(game.i18n.format("TRGSL.publish.note.flags", { list: p.report.droppedFlags.join(", ") }));
      if (p.report.remapped.length) notes.push(game.i18n.format("TRGSL.publish.note.remapped", { n: p.report.remapped.length }));
    }
    const o = this.values.options; const isActor = this.doc.documentName === "Actor"; const plain = ["Scene", "Macro"].includes(this.doc.documentName);
    return {
      name: this.doc.name, mode: this.mode, isUpdate: this.mode === "update" || this.mode === "propose", isPropose: this.mode === "propose", isVariant: this.mode === "variant", isActor, plain, offerPropose: offer === "propose", offerResolve: offer === "resolve" && !isCarried(this.doc), role: role ? game.i18n.localize(`TRGSL.role.${role}`) : "",
      author: getSetting("contributorName") || session.name || session.login, login: session.login,
      packs: this.packs.map((x) => ({ key: x.key, label: x.label.replace(/^Shared /, ""), selected: x.key === this.values.pack })),
      version: p?.entry.version ?? (this.mode === "update" && this.previous ? bumpVersion(this.previous.version, this.values.bump) : "1.0.0"), previousVersion: this.previous?.version ?? null,
      bumps: ["patch", "minor", "major"].map((b) => ({ key: b, label: game.i18n.localize(`TRGSL.publish.bump.${b}`), selected: b === this.values.bump })),
      form: this.values, facts: { level: this.facts.level ?? "–", el: this.facts.effectiveLevel ?? "–", dp: this.facts.designPoints ?? "–", traits: (p?.entry.meta.traits ?? []).join(", ") || "–" },
      status: game.i18n.localize(this.mode === "propose" ? "TRGSL.publish.status.propose" : this.mode === "update" ? "TRGSL.publish.status.update" : this.link ? "TRGSL.publish.status.linked" : "TRGSL.publish.status.new"), parent: this.mode === "variant" ? this.link : null,
      options: OPTION_KEYS.filter((k) => isActor || !["token", "embeddedItems", "spells", "abilities"].includes(k)).filter((k) => !plain || !["portrait", "icons", "effects", "gmNotes"].includes(k)).map((k) => ({ key: k, label: game.i18n.localize(k === "otherArt" && this.doc.documentName === "Scene" ? "TRGSL.publish.option.otherArtScene" : k === "otherArt" && this.doc.documentName === "Macro" ? "TRGSL.publish.option.otherArtMacro" : `TRGSL.publish.option.${k}`), checked: o[k] === true, disabled: (k === "spells" || k === "abilities") && !o.embeddedItems })),
      restored: o.state === "restored", asIs: o.state === "asIs",
      contents: p ? [["items", p.entry.contents.items], ["spells", p.entry.contents.spells], ["feats", p.entry.contents.feats], ["abilities", p.entry.contents.abilities], ["equipment", p.entry.contents.equipment], ["effects", p.entry.contents.effects], ["pages", p.entry.contents.pages], ["results", p.entry.contents.results], ...["levels", "walls", "lights", "tiles", "drawings", "notes", "sounds", "regions", "lines"].map((k) => [k, p.entry.contents[k] ?? 0])].filter(([, n]) => n > 0).map(([k, n]) => `${n} ${game.i18n.localize(`TRGSL.publish.contents.${k}`)}`).join(", ") : "",
      reset: p?.report.reset.slice(0, 12).map((r) => `${r.what}: ${r.from} → ${r.to}`) ?? [], resetMore: Math.max(0, (p?.report.reset.length ?? 0) - 12),
      removedEffects: p?.report.removedEffects.map((e) => `${e.name} (${e.on})`) ?? [],
      validation: this.validation ? { status: this.validation.status, line: game.i18n.format("TRGSL.validation.publishLine", { status: game.i18n.localize(`TRGSL.validation.severity.${this.validation.status}`) }) } : null,
      files, rows, warnings, notes, blocked, busy: this.busy, loading: this.busy === "loading", error: this.error, canPublish: Boolean(p) && !blocked && !this.busy && session.state === "signedIn"
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this.stale) { this.stale = false; queueMicrotask(() => this.render()); }
    if (this.element.dataset.trgslBound) return;
    this.element.dataset.trgslBound = "true";
    this.element.addEventListener("change", (event) => this.#onChange(event));
  }

  #onChange(event) {
    const t = event.target; if (!t?.name) return;
    if (t.name.startsWith("opt.")) this.values.options[t.name.slice(4)] = t.checked;
    else if (t.name === "state") this.values.options.state = t.value;
    else { this.values[t.name] = t.value; if (t.name === "description") this.values.descriptionTouched = true; }
    if (t.type === "checkbox" || t.type === "radio" || t.tagName === "SELECT") this.#build();
  }

  #meta() { return { description: this.values.description, source: this.values.source, tags: this.values.tags, notes: this.values.notes, bump: this.values.bump }; }

  static async #noSubmit(event) { event?.preventDefault?.(); }
  static async #refresh() { this.fileCache.clear(); this.busy = "loading"; this.render(); await this.#load(); }
  static async #cancel() { this.close(); }
  static async #resolve() { (await import("./merge-window.mjs")).openMergeWindow(this.doc, "conflict"); this.close(); }
  static async #switchMode() { openPublishDialog(this.doc, "propose"); this.close(); }

  static async #validation() { (await import("./validation-window.mjs")).openValidation(this.doc); }

  static async #saveDraft() {
    if (this.doc.pack) { ui.notifications.warn(game.i18n.localize("TRGSL.publish.draftPack")); return; }
    await this.doc.update({ [`flags.${MODULE_ID}.draft`]: { pack: this.values.pack, meta: this.#meta(), options: { ...this.values.options }, savedAt: new Date().toISOString() } }, { render: false, trgSharedLibrarySync: true });
    ui.notifications.info(game.i18n.format("TRGSL.publish.draftSaved", { name: this.doc.name }));
    this.close();
  }

  static async #publish() {
    if (this.busy) return;
    if (this.validation?.errors) {
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: game.i18n.localize("TRGSL.validation.title") }, classes: ["trgsl", "trgsl-dialog"], content: `<p>${foundry.utils.escapeHTML(game.i18n.format("TRGSL.validation.publishConfirm", { name: this.doc.name, n: this.validation.errors }))}</p>`, rejectClose: false });
      if (!yes) return;
    }
    this.busy = "publishing"; this.error = null; this.render();
    if (this.mode === "propose") {
      const sent = await proposeUpdate({ doc: this.doc, meta: this.#meta(), options: { ...this.values.options } });
      this.busy = "";
      if (sent.ok) { ui.notifications.info(game.i18n.format("TRGSL.proposal.submitted", { name: this.doc.name })); this.close(); return; }
      this.error = `${redact(sent.error.message)} ${sent.error.recovery ?? ""}`.trim(); this.render(); return;
    }
    const item = { doc: this.doc, pack: this.values.pack, mode: this.mode, id: this.sharedId, baseRevision: this.mode === "update" ? this.link?.revision : undefined, parent: this.mode === "variant" && this.link ? { id: this.link.id, revision: this.link.revision, version: this.link.version } : null, meta: this.#meta(), options: { ...this.values.options } };
    const items = [item];
    if (this.values.options.associated && this.preview) {
      // Linked world documents that are not shared yet travel in the same commit, so the links resolve everywhere.
      const seen = new Set([this.doc.uuid]);
      for (const w of this.preview.report.worldLinks) {
        const linked = ["Actor", "Item", "JournalEntry", "RollTable", "Scene", "Macro"].includes(w.type) ? game.collections.get(w.type)?.get(w.ref.split(".")[1]) : null;
        if (!linked || seen.has(linked.uuid) || linkOf(linked)) continue;
        seen.add(linked.uuid);
        const pack = packsFor(linked.documentName, linked.type, linked.toObject())[0]?.key; if (!pack) continue;
        items.push({ doc: linked, pack, mode: "new", id: newSharedId(), meta: { notes: `Published with ${this.doc.name}.` }, options: { ...this.values.options, associated: false } });
      }
    }
    const out = await publishDocuments(items);
    this.busy = "";
    if (out.ok) {
      const done = out.result.published.find((x) => x.id === this.sharedId) ?? out.result.published[0];
      ui.notifications.info(done ? game.i18n.format("TRGSL.publish.done", { name: done.name, version: done.version }) : game.i18n.format("TRGSL.publish.unchanged", { name: this.doc.name }));
      this.close(); return;
    }
    if (out.queued) { ui.notifications.warn(game.i18n.format("TRGSL.publish.queued", { name: this.doc.name })); this.close(); return; }
    this.error = `${redact(out.error.message)} ${out.error.recovery ?? ""}`.trim();
    if (out.error.code === "publish.conflict" || out.error.code === "publish.notOwner") await this.#load(); else this.render();
  }
}

const open = new Map();
export function openPublishDialog(doc, mode = "new") {
  if (!game.user.isGM) return null;
  const key = `${doc.uuid}:${mode}`;
  let app = open.get(key);
  if (!app) { app = new PublishDialog(doc, mode); open.set(key, app); app.addEventListener?.("close", () => open.delete(key), { once: true }); }
  app.render({ force: true });
  return app;
}
