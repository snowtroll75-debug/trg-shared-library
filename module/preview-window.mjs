/**
 * A read-only look at a shared entry without importing it: its statistics, attacks, abilities, spells, mechanics and artwork,
 * and every action that can follow. Nothing here can edit the shared document: the window has no fields, the compendium is
 * locked, and descriptions are shown as plain text.
 */
import { MODULE_ID } from "./constants.mjs";
import { FACETS, facetsOf } from "./facets.mjs";
import { services, runSync, sharedPack } from "./foundry.mjs";
import { allowed, favourites, toggleFavourite, linkedWorldDocuments, packLabel, remoteView } from "./local.mjs";
import { redact } from "./log.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TRGSL.preview.${key}`, data) : game.i18n.localize(`TRGSL.preview.${key}`));
const plain = (html, max = 1600) => { const t = new DOMParser().parseFromString(String(html ?? ""), "text/html").body.textContent.replace(/\s+\n/g, "\n").trim(); return t.length > max ? `${t.slice(0, max)}…` : t; };
const get = (o, path) => foundry.utils.getProperty(o, path);
const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const STATS = [["hp", "system.resources.hp.max"], ["pp", "system.resources.pp.max"], ["defence", "system.combat.defence.total"], ["attack", "system.combat.attack.total"], ["initiative", "system.combat.initiative.total"], ["fortitude", "system.combat.saves.fortitude.total"], ["reflex", "system.combat.saves.reflex.total"], ["will", "system.combat.saves.will.total"]];

function sections(doc) {
  const out = []; const push = (title, rows) => { if (rows.length) out.push({ title, rows }); };
  if (doc.documentName === "Actor") {
    push(L("sec.statistics"), STATS.map(([key, path]) => [L(`stat.${key}`), n(get(doc, path))]).filter(([, v]) => v !== null).map(([label, value]) => ({ label, value })));
    const items = doc.items.contents; const of = (...types) => items.filter((i) => types.includes(i.type));
    push(L("sec.attacks"), of("weapon").map((i) => ({ label: i.name, value: [i.system.damage, i.system.damageType, i.system.traits && i.system.traits !== "-" ? i.system.traits : ""].filter(Boolean).join(" · ") })));
    push(L("sec.abilities"), of("ability").map((i) => ({ label: i.name, value: plain(i.system.description, 160) })));
    push(L("sec.feats"), of("feat").map((i) => ({ label: i.name, value: i.system.category ?? "" })));
    push(L("sec.spells"), of("spell").map((i) => ({ label: i.name, value: [n(i.system.ppCost) !== null ? `${i.system.ppCost} PP` : "", i.system.usesPerDay ? i.system.usesPerDay : "", i.system.traits ?? ""].filter(Boolean).join(" · ") })));
    push(L("sec.equipment"), of("armour", "shield", "gear", "consumable", "ammunition").map((i) => ({ label: i.name, value: i.system.quantity > 1 ? `× ${i.system.quantity}` : "" })));
    push(L("sec.build"), of("creature-type", "class", "race", "heritage", "background").map((i) => ({ label: i.name, value: i.type })));
  } else if (doc.documentName === "Item") {
    push(L("sec.effects"), doc.effects.contents.flatMap((e) => (e.changes ?? e.system?.changes ?? []).map((c) => ({ label: e.name, value: `${c.key} ${c.type ?? ""} ${c.value}` }))));
  } else if (doc.documentName === "Scene") {
    push(L("sec.scene"), [["levels", doc.levels?.size], ["walls", doc.walls.size], ["lights", doc.lights.size], ["tiles", doc.tiles.size], ["drawings", doc.drawings.size], ["notes", doc.notes.size], ["sounds", doc.sounds.size], ["regions", doc.regions.size]].filter(([, v]) => v).map(([k, v]) => ({ label: game.i18n.localize(`TRGSL.publish.contents.${k}`), value: v })).concat([{ label: L("sceneSize"), value: `${doc.width} × ${doc.height}, ${doc.grid.size} px = ${doc.grid.distance} ${doc.grid.units}` }]));
  } else if (doc.documentName === "JournalEntry") {
    push(L("sec.pages"), doc.pages.contents.map((p) => ({ label: p.name, value: plain(p.text?.content, 160) })));
  } else if (doc.documentName === "RollTable") {
    push(L("sec.results"), [{ label: L("formula"), value: doc.formula }, ...doc.results.contents.slice(0, 40).map((r) => ({ label: Array.isArray(r.range) ? r.range.join("–") : "", value: plain(r.description ?? r.name ?? r.text, 120) || r.name || "" }))]);
  }
  return out;
}

export class PreviewWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["trgsl", "trgsl-preview"], tag: "div",
    window: { title: "TRGSL.preview.title", icon: "fa-solid fa-eye", resizable: true }, position: { width: 760, height: 680 },
    actions: { act: PreviewWindow.#act, download: PreviewWindow.#download, sheet: PreviewWindow.#sheet, favourite: PreviewWindow.#favourite, close: PreviewWindow.#close }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/preview.hbs`, scrollable: [".trgsl-preview-main"] } };

  constructor(id, options = {}) { super({ id: `trgsl-preview-${id}`, ...options }); this.entryId = id; this.row = null; this.doc = null; this.busy = true; this.error = null; this.#load(); }
  get title() { return `${L("title")}: ${this.row?.name ?? this.doc?.name ?? ""}`; }

  async #load() {
    this.busy = true;
    try {
      const view = await remoteView(); this.row = view.index.entries?.[this.entryId] ? { id: this.entryId, ...view.index.entries[this.entryId] } : null; this.view = view;
      const pack = this.row ? sharedPack(this.row.pack) : null;
      this.doc = pack && pack.index.has(this.entryId) ? await pack.getDocument(this.entryId) : null;
      if (!this.row && !this.doc) this.error = L("gone");
    } catch (error) { this.error = redact(error.message); }
    this.busy = false; if (this.rendered) this.render(); else this.stale = true;
  }
  _onRender(context, options) {
    super._onRender?.(context, options);
    const title = this.window?.title; if (title) title.textContent = this.title; // the name is known only after loading
    const handle = this.element.querySelector("[data-drag]");
    // Dragging the handle into the sidebar or onto the canvas is Foundry's own import of a compendium document; the module's hook links the copy and applies the validation gate.
    if (handle && this.doc) handle.addEventListener("dragstart", (event) => { event.dataTransfer.setData("text/plain", JSON.stringify({ type: this.doc.documentName, uuid: this.doc.uuid })); });
  }
  _onFirstRender(context, options) { super._onFirstRender?.(context, options); if (this.stale) { this.stale = false; this.render(); } }

  async _prepareContext() {
    const row = this.row; const doc = this.doc; if (!row && !doc) return { loading: this.busy, error: this.error };
    const entry = doc?.flags?.[MODULE_ID]?.entry ?? null;
    // Facts: from the index; for an entry published before facts were recorded, from the downloaded document.
    const facets = row?.facets ?? (doc ? facetsOf(doc.documentName, doc.type, doc.toObject()) : null);
    const facts = facets ? (FACETS[facets.kind] ?? []).filter(([key]) => facets[key] !== undefined).map(([key, label, type]) => ({ label, value: type === "flag" ? L("yes") : Array.isArray(facets[key]) ? facets[key].join(", ") : String(facets[key]) })) : [];
    const world = doc ? linkedWorldDocuments().find((x) => x.link?.id === this.entryId)?.doc ?? null : null;
    const here = Boolean(doc); const archived = row?.status === "archived"; const mine = String(row?.owner ?? "").toLowerCase() === this.view?.me;
    const act = (key, icon, extra = {}) => ({ key, icon, label: L(`act.${key}`), ...extra });
    const actions = here ? [
      act("import", "fa-file-import"), act("dependencies", "fa-diagram-project"), act("validate", "fa-clipboard-check"), ["Actor", "Item"].includes(doc.documentName) && game.user.isGM ? act("automation", "fa-vial-circle-check") : null, act("history", "fa-clock-rotate-left"),
      world ? act("compare", "fa-code-compare") : null,
      act("feedback", "fa-comments"), this.view?.role === "administrator" ? act("review", "fa-book-open") : null,
      allowed("variant") ? act("variant", "fa-code-branch") : null,
      !mine && allowed("propose", row) ? act("propose", "fa-paper-plane") : null
    ].filter(Boolean) : [];
    const img = doc ? (doc.documentName === "Scene" ? doc.thumb : doc.img) : null;
    const description = doc ? plain(doc.documentName === "Actor" ? doc.system?.details?.biography : doc.documentName === "Macro" ? "" : doc.system?.description ?? "") : "";
    return {
      loading: this.busy, error: this.error, here, archived, name: row?.name ?? doc.name, img, token: doc?.documentName === "Actor" ? doc.prototypeToken?.texture?.src : null,
      category: packLabel(row?.pack ?? entry?.pack), author: row?.authorName ?? row?.author ?? entry?.authorName, version: row?.version ?? entry?.version, revision: row?.revision ?? entry?.revision, updated: row?.updated ? new Date(row.updated).toLocaleDateString() : "",
      source: row?.source ?? "", tags: (row?.tags ?? []).join(", "), summary: row?.description ?? "", status: row?.status && row.status !== "published" ? game.i18n.localize(`TRGSL.dash.badge.${row.status}`) : "", variant: Boolean(row?.parent),
      validation: row?.validation ? { status: row.validation, label: game.i18n.localize(`TRGSL.validation.severity.${row.validation}`) } : null,
      requires: (row?.requires ?? []).map((id) => ({ label: game.modules.get(id)?.title ?? id, missing: !game.modules.get(id)?.active })),
      facts, sections: doc ? sections(doc) : [], description, command: doc?.documentName === "Macro" ? String(doc.command ?? "") : "", macroType: doc?.documentName === "Macro" ? doc.type : "",
      actions, favourite: favourites().has(this.entryId), uuid: doc?.uuid ?? "", documentName: doc?.documentName ?? row?.documentType
    };
  }

  static async #act(event, target) {
    const key = target.dataset.key; const A = await import("./actions.mjs");
    try {
      if (key === "feedback" || key === "review") { (await import("./review-window.mjs")).openReview(this.entryId, { tab: key === "review" ? "promotion" : "feedback" }); return; }
      if (key === "compare") { const world = linkedWorldDocuments().find((x) => x.link?.id === this.entryId)?.doc; if (world) await A.runAction("compare", world); return; }
      await A.runAction(key, this.doc);
    } catch (error) { ui.notifications.error(redact(error.message)); }
  }
  static async #download() { this.busy = true; this.render(); await runSync({ filter: { ids: [this.entryId] }, includeHeld: true, kind: "manual" }); services().state.remoteStale = true; await this.#load(); }
  static async #sheet() { this.doc?.sheet.render({ force: true }); }
  static async #favourite() { await toggleFavourite(this.entryId); this.render(); }
  static async #close() { this.close(); }
}

export function openPreview(id) { const app = new PreviewWindow(id); app.render({ force: true }); return app; }
