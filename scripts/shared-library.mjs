/**
 * TRG Prime – Shared Library. Entry point.
 * Independent of the core's internals and of every sourcebook: each is detected at runtime.
 */
import { DATA_VERSION, MODULE_ID, MODULE_TITLE } from "../module/constants.mjs";
import { registerSettings, getSetting, setSetting } from "../module/settings.mjs";
import { log, setDebugSource } from "../module/log.mjs";
import { liveCompatibility, liveSourcebooks } from "../module/compat.mjs";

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
  game.modules.get(MODULE_ID).api = Object.freeze({
    openSetup: openWizard,
    status: (options) => connectionStatus(options),
    session: () => library().auth.session(),
    signOut: () => library().auth.signOut(),
    sourcebooks: liveSourcebooks,
    diagnostics: () => ({ version: game.modules.get(MODULE_ID).version, session: library().auth.session(), requests: library().github.requests, rate: { ...library().github.rate }, log: log.history() })
  });
  try { if (game.users.activeGM?.isSelf ?? true) await migrate(); } catch (error) { log.error("migration failed; nothing was changed by the failed step", error); }
  if (!getSetting("enabled")) return;
  if (getSetting("loginCheck")) loginCheck();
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
  button.addEventListener("click", () => openWizard());
  const first = section.querySelector("button"); if (first) first.before(button); else section.append(button);
}
Hooks.on("renderSettings", (application, html) => {
  if (ready && !usable) return;
  addSidebarButton(html instanceof HTMLElement ? html : html?.[0]);
});

/** Shared entries are read-only: an accidental edit to a shared compendium entry is refused, with the reason. */
for (const hook of ["preUpdateActor", "preUpdateItem", "preUpdateJournalEntry", "preUpdateRollTable"]) {
  Hooks.on(hook, (document, changes, options) => {
    if (!document.pack?.startsWith("world.shared-") || options?.trgSharedLibrarySync === true) return true;
    ui.notifications.warn(game.i18n.localize("TRGSL.pack.readOnly"));
    return false;
  });
}
