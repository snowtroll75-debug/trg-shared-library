/** The library's own window: connection, what has changed, synchronise, pending publications and history. */
import { MODULE_ID, SHARED_PACKS } from "./constants.mjs";
import { getSetting } from "./settings.mjs";
import { connectionStatus } from "./library.mjs";
import { describeChanges } from "./sync.mjs";
import { services, runSync, cancelSync, checkForChanges, processQueue, onStateChange, sharedPack } from "./foundry.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const label = (key) => SHARED_PACKS.find((p) => p.key === key)?.label.replace(/^Shared /, "") ?? key;
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "–");

export class LibraryWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "trgsl-library", classes: ["trgsl", "trgsl-library"],
    window: { title: "TRGSL.library.title", icon: "fa-solid fa-book-atlas", resizable: true },
    position: { width: 760, height: 620 },
    actions: { syncAll: LibraryWindow.#syncAll, syncCategory: LibraryWindow.#syncCategory, check: LibraryWindow.#check, cancel: LibraryWindow.#cancel, setup: LibraryWindow.#setup, retryQueue: LibraryWindow.#retryQueue, dropQueued: LibraryWindow.#dropQueued, openPack: LibraryWindow.#openPack, tab: LibraryWindow.#tab }
  };
  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/library.hbs`, scrollable: [".trgsl-library-main"] } };

  view = "changes"; status = null; counts = null; #stop = null; #pending = false;

  async _preFirstRender(context, options) {
    await super._preFirstRender?.(context, options);
    this.#stop = onStateChange(() => this.#refresh());
    this.#probe();
  }
  /** Coalesce bursts of progress into one render per frame. */
  #refresh() { if (this.#pending || !this.rendered) return; this.#pending = true; requestAnimationFrame(() => { this.#pending = false; if (this.rendered) this.render(); }); }
  async #probe() {
    this.status = await connectionStatus({ probe: true }).catch(() => ({ state: "offline" }));
    this.counts = await services().packs.localIndex().catch(() => new Map());
    if (this.status.state === "connected") await checkForChanges();
    this.#refresh();
  }

  async _prepareContext() {
    const s = services(); const st = s.state; const session = s.auth.session();
    const state = this.status?.state ?? (globalThis.navigator?.onLine === false ? "offline" : "checking");
    const plan = st.lastCheck?.plan ?? null; const last = st.lastResult; const history = getSetting("syncHistory") ?? [];
    const byPack = new Map(); for (const e of this.counts?.values() ?? []) byPack.set(e.pack, (byPack.get(e.pack) ?? 0) + 1);
    const row = (kind) => (e) => ({ kind: game.i18n.localize(`TRGSL.library.kind.${kind}`), name: e.name ?? "", category: label(e.pack), detail: e.version ? `${e.version}${e.author ? ` · ${e.author}` : ""}` : e.reason ?? "", bad: kind === "failed" });
    const waiting = plan ? [...plan.add.map(row("new")), ...plan.heldNew.map(row("heldNew")), ...plan.update.map((e) => row("update")({ ...e, name: this.counts?.get(e.id)?.name })), ...plan.heldUpdates.map((e) => row("heldUpdate")({ ...e, name: this.counts?.get(e.id)?.name })), ...plan.remove.map(row("remove")), ...plan.archived.map(row("archived"))] : [];
    const lastRows = last ? [...last.added.map(row("new")), ...last.updated.map(row("update")), ...last.removed.map(row("remove")), ...last.failed.map((f) => row("failed")({ ...f, name: f.path }))] : [];
    const progress = st.progress ? { ...st.progress, percent: st.progress.total ? Math.round((st.progress.done / st.progress.total) * 100) : 0 } : null;
    return {
      view: this.view, is: { changes: this.view === "changes", queue: this.view === "queue", history: this.view === "history", contents: this.view === "contents" },
      state, stateLabel: game.i18n.localize(`TRGSL.library.state.${state}`), stateOk: state === "connected", session, login: session.login,
      repo: `${getSetting("repoOwner")}/${getSetting("repoName")}`, total: this.counts?.size ?? 0,
      lastSync: when(history[0]?.at), autoSync: getSetting("autoSync"), minutes: getSetting("syncMinutes"),
      running: Boolean(st.progress), progress, canSync: state === "connected" && !st.progress,
      checkError: st.lastCheck?.error ?? null, checkedAt: when(st.lastCheck?.at),
      waiting, waitingSummary: plan ? describeChanges({ added: [...plan.add, ...plan.heldNew], updated: [...plan.update, ...plan.heldUpdates], removed: plan.remove }) : "", upToDate: Boolean(plan) && waiting.length === 0,
      held: plan ? plan.pending : 0,
      last: last ? { at: when(last.at), ok: last.ok, summary: last.summary, stopped: last.stopped, recovery: last.recovery, cancelled: last.cancelled, ms: last.ms, requests: last.requests, artwork: last.artwork, rows: lastRows, unresolved: last.unresolvedList ?? [] } : null,
      queue: s.queue.list().map((q) => ({ ...q, queuedAt: when(q.queuedAt), category: label(q.pack), modeLabel: game.i18n.localize(`TRGSL.publish.mode.${q.mode}`) })),
      history: history.map((h) => ({ ...h, at: when(h.at), kindLabel: game.i18n.localize(`TRGSL.library.job.${h.kind}`), seconds: h.ms != null ? (h.ms / 1000).toFixed(1) : "–" })),
      packs: SHARED_PACKS.map((p) => ({ key: p.key, label: p.label, count: byPack.get(p.key) ?? 0 })),
      queueCount: s.queue.list().length
    };
  }

  static async #tab(event, target) { this.view = target.dataset.view; this.render(); }
  static async #syncAll() { await runSync({ includeHeld: true, kind: "manual" }); this.counts = await services().packs.localIndex(); await checkForChanges(); }
  static async #syncCategory() {
    const key = this.element.querySelector("select[name='category']")?.value; if (!key) return;
    await runSync({ filter: { packs: [key] }, includeHeld: true, kind: "category" }); this.counts = await services().packs.localIndex(); await checkForChanges();
  }
  static async #check() { this.status = null; this.render(); await this.#probe(); if (!services().state.lastCheck?.plan) ui.notifications.warn(game.i18n.localize("TRGSL.library.cannotCheck")); }
  static async #cancel() { cancelSync(); }
  static async #setup() { (await import("./wizard.mjs")).openSetupWizard(); }
  static async #retryQueue() {
    const s = services();
    for (const q of s.queue.list()) if (q.needsReview) await s.queue.add({ ...q, needsReview: false });
    await processQueue(); this.render();
  }
  static async #dropQueued(event, target) { await services().queue.remove(target.dataset.uuid); this.render(); }
  static async #openPack(event, target) { sharedPack(target.dataset.key)?.render(true); }

  async close(options) { this.#stop?.(); this.#stop = null; return super.close(options); }
}

let open = null;
export function openLibraryWindow() {
  if (!game.user.isGM) return null;
  if (!open) { open = new LibraryWindow(); open.addEventListener?.("close", () => { open = null; }, { once: true }); }
  open.render({ force: true });
  return open;
}
