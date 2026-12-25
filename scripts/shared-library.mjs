/**
 * TRG Prime – Shared Library. Entry point.
 * Independent of the core's internals and of every sourcebook: each is detected at runtime.
 */
import { DATA_VERSION, MODULE_ID, MODULE_TITLE } from "../module/constants.mjs";
import { registerSettings, getSetting, setSetting } from "../module/settings.mjs";
import { log, setDebugSource } from "../module/log.mjs";
import { liveCompatibility, liveSourcebooks } from "../module/compat.mjs";
import { registerMenus } from "../module/menus.mjs";
import { copyLinkFrom, entryOf } from "../module/links.mjs";

registerMenus();

let usable = false;
let ready = false;

const currentUserIsGM = () => {
  // `game.user` does not exist yet at init; the world data does.
  const me = game.data?.users?.find((u) => u._id === game.userId);
  return Number(me?.role ?? 0) >= CONST.USER_ROLES.GAMEMASTER;
};

Hooks.once("init", () => {
  const isGM = currentUserIsGM();
  registerSettings(game.settings, { isGM, localize: (k) => k });
  setDebugSource(() => { try { return game.settings.get(MODULE_ID, "debug") === true; } catch { return false; } });
  game.settings.registerMenu(MODULE_ID, "setup", {
    name: "TRGSL.menu.setup.name", label: "TRGSL.menu.setup.label", hint: "TRGSL.menu.setup.hint",
    icon: "fa-solid fa-book-atlas", restricted: true,
    type: class extends foundry.applications.api.ApplicationV2 {
      render() { openWizard(); return this; }
    }
  });
});

async function openWizard() {
  if (!game.user?.isGM) return;
  const { openSetupWizard } = await import("../module/wizard.mjs");
  return openSetupWizard();
}

/** The library's window once the world is set up; the wizard until then. */
async function openMain(area = null) {
  if (!game.user?.isGM) return null;
  if (!getSetting("setupComplete")) return openWizard();
  const { openDashboard } = await import("../module/dashboard.mjs");
  return openDashboard(typeof area === "string" ? area : null);
}

/** Stepwise world-data migrations. Each step is idempotent and touches only this module's own settings. */
async function migrate() {
  const from = getSetting("dataVersion");
  if (from >= DATA_VERSION) return;
  // Version 1 is the first: nothing to convert.
  await setSetting("dataVersion", DATA_VERSION);
  log.info(`world data at version ${DATA_VERSION} (was ${from})`);
}

Hooks.once("ready", async () => {
  if (!game.user.isGM) return; // Players get no controls, no services and no network calls.
  ready = true;
  const compatibility = liveCompatibility();
  if (!compatibility.ok) {
    document.querySelector("[data-trgsl-open]")?.remove();
    for (const p of compatibility.problems) ui.notifications.error(`${MODULE_TITLE}: ${p.text}`, { permanent: true });
    log.error("not started:", compatibility.problems.map((p) => p.text).join(" "));
    return;
  }
  usable = true;
  addSidebarButton();
  const { library, connectionStatus, loginCheck } = await import("../module/library.mjs");
  const flows = await import("../module/foundry.mjs");
  game.modules.get(MODULE_ID).api = Object.freeze({
    open: openMain, openSetup: openWizard,
    status: (options) => connectionStatus(options),
    session: () => library().auth.session(),
    signOut: () => library().auth.signOut(),
    sourcebooks: liveSourcebooks,
    /** Synchronise now. `filter` may name `packs` or shared `ids`. Resolves with what happened; never throws. */
    sync: (options) => flows.runSync(options),
    check: () => flows.checkForChanges(),
    /** Open the publishing window for a document. */
    publish: async (document, mode = "new") => (await import("../module/publish-dialog.mjs")).openPublishDialog(document, mode),
    pending: () => flows.services().queue.list(),
    /** This account's role in the library, read from the library itself. */
    role: async () => (await (await import("../module/local.mjs")).remoteView({ force: true })).role,
    /** Open the comparison window for a linked world document: "updateLocal" or "conflict". */
    compare: async (document, mode = "updateLocal") => (await import("../module/merge-window.mjs")).openMergeWindow(document, mode),
    linkOf: flows.linkOf, entryOf: flows.entryOf,
    diagnostics: () => ({ version: game.modules.get(MODULE_ID).version, session: library().auth.session(), requests: library().github.requests, rate: { ...library().github.rate }, queue: flows.services().queue.list().length, lastSync: (getSetting("syncHistory") ?? [])[0] ?? null, log: log.history() })
  });
  try { if (game.users.activeGM?.isSelf ?? true) await migrate(); } catch (error) { log.error("migration failed; nothing was changed by the failed step", error); }
  if (!getSetting("enabled")) return;
  if (!getSetting("setupComplete")) { if (getSetting("loginCheck")) loginCheck(); return; }
  // A newer version of the module may add categories (0.4.0: scenes and macros). Make their compendia in a world that was set up earlier.
  try {
    if (game.users.activeGM?.isSelf ?? true) { const packs = await import("../module/packs.mjs"); const missing = packs.planPacks(packs.existingPacks()).create; if (missing.length) { await packs.ensurePacks(); log.info(`added shared compendia: ${missing.map((m) => m.label).join(", ")}`); } }
  } catch (error) { log.warn("could not add the new shared compendia; open the setup wizard to add them", error); }
  flows.startScheduler();
  // GM login: one probe of the connection, then a look for new shared content (and anything queued while offline).
  const status = getSetting("loginCheck") ? await loginCheck() : null;
  if ((!status || status.state === "connected") && (game.users.activeGM?.isSelf ?? true)) flows.autoCheck("login").catch((error) => log.warn("login synchronisation check failed", error));
});

/**
 * A document made from a shared compendium entry (dragged into the world, onto a sheet or a scene)
 * is an independent local copy. It keeps a note of where it came from and nothing else ties it to
 * the library: later revisions never change it, and it works with this module removed.
 */
/** Loaded once the game is ready (it needs the system); the hook below is synchronous. */
let validationGate = null;
Hooks.once("ready", async () => { if (game.user?.isGM) validationGate = await import("../module/validate-live.mjs").catch(() => null); });
for (const name of ["Actor", "Item", "JournalEntry", "RollTable", "Scene", "Macro"]) {
  Hooks.on(`preCreate${name}`, (document) => {
    if (document.pack) return;
    const entry = entryOf(document); if (!entry) return;
    // Content the validator finds unusable never reaches the world, however it was brought in (a drag from the compendium included).
    if (validationGate && getSetting("validation") !== false) {
      const data = document.toObject(); delete data.flags?.[MODULE_ID];
      const { summary } = validationGate.validateData(data, { documentName: name, acknowledged: entry.validation?.acknowledged ?? [] });
      if (!summary.usable) { ui.notifications.error(game.i18n.format("TRGSL.validation.blocked", { name: document.name }) + " " + (summary.findings.find((f) => f.severity === "critical")?.title ?? ""), { permanent: true }); return false; }
    }
    document.updateSource({ flags: { [MODULE_ID]: { entry: null, link: copyLinkFrom(entry) } } });
  });
}

/** A script macro taken from the library is somebody else's code: say so once, when it arrives in the world. Nothing runs it. */
Hooks.on("createMacro", (macro, options, userId) => {
  if (userId !== game.user?.id || macro.pack || macro.type !== "script") return;
  const link = macro.flags?.[MODULE_ID]?.link; if (link?.role !== "copy") return;
  ui.notifications.warn(game.i18n.format("TRGSL.import.macroScript", { name: macro.name, author: link.author ?? "another Gamesmaster" }), { permanent: true });
});

/**
 * The library's button, in the sidebar's Settings tab beside the Codex's (GM only).
 * The sidebar is drawn before `ready`, so the button is added from both places: by the render hook
 * whenever the tab is drawn, and once at `ready` for a tab that was drawn earlier.
 */
function addSidebarButton(root = document.querySelector("#settings")) {
  if (!game.user?.isGM || !root || root.querySelector("[data-trgsl-open]")) return;
  const section = root.querySelector("section.settings"); if (!section) return;
  const button = document.createElement("button");
  button.type = "button"; button.dataset.trgslOpen = "true";
  button.dataset.tooltip = game.i18n.localize("TRGSL.sidebar.tooltip");
  button.innerHTML = `<i class="fa-solid fa-book-atlas" inert></i> ${game.i18n.localize("TRGSL.sidebar.button")}`;
  button.addEventListener("click", () => openMain());
  const first = section.querySelector("button"); if (first) first.before(button); else section.append(button);
}
Hooks.on("renderSettings", (application, html) => {
  if (ready && !usable) return;
  addSidebarButton(html instanceof HTMLElement ? html : html?.[0]);
});

/** Shared entries are read-only: an accidental edit to a shared compendium entry is refused, with the reason. */
for (const hook of ["preUpdateActor", "preUpdateItem", "preUpdateJournalEntry", "preUpdateRollTable", "preUpdateScene", "preUpdateMacro"]) {
  Hooks.on(hook, (document, changes, options) => {
    if (!document.pack?.startsWith("world.shared-") || options?.trgSharedLibrarySync === true) return true;
    ui.notifications.warn(game.i18n.localize("TRGSL.pack.readOnly"));
    return false;
  });
}
