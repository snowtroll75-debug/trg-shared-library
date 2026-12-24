/**
 * Context-menu and sheet-header entries. Gamesmasters only; each entry appears only where it applies.
 * Registered while the module loads (directories build their menus before `ready`), so this file
 * imports nothing heavy: the actions themselves load when one is chosen.
 */
import { MODULE_ID } from "./constants.mjs";
import { ACTION_ICONS, ALL_ACTIONS, actionsFor, linkOf } from "./links.mjs";

const DOCUMENTS = ["Actor", "Item", "JournalEntry", "RollTable"];
const setting = (key) => { try { return game.settings.get(MODULE_ID, key); } catch { return false; } };
const usable = () => Boolean(game.user?.isGM) && setting("enabled") === true && setting("setupComplete") === true && game.modules.get(MODULE_ID)?.api;
const who = () => ({ isGM: Boolean(game.user?.isGM), login: game.modules.get(MODULE_ID)?.api?.session?.()?.login ?? null });
const idOf = (li) => { const el = li?.[0] ?? li; return el?.dataset?.entryId ?? el?.dataset?.documentId ?? el?.closest?.("[data-entry-id]")?.dataset?.entryId ?? null; };
const actions = () => import("./actions.mjs");

/** A directory or compendium row's document. A compendium row is known only by its index until it is opened. */
function peek(name, app, li) {
  const id = idOf(li); if (!id) return null;
  const collection = app?.collection?.documentName === name ? app.collection : game.collections.get(name);
  if (collection?.metadata) { const row = collection.index.get(id); return row ? { documentName: name, id, name: row.name, type: row.type, pack: collection.collection, flags: row.flags ?? {}, __load: () => collection.getDocument(id) } : null; }
  return collection?.get(id) ?? null;
}
const load = async (found) => (found?.__load ? found.__load() : found);

function addEntryOptions(name, app, options) {
  if (!Array.isArray(options) || options.some((o) => o.trgSharedLibrary)) return;
  for (const key of ALL_ACTIONS) {
    options.push({
      name: `TRGSL.menu.${key}`, icon: `<i class="fa-solid ${ACTION_ICONS[key]}"></i>`, trgSharedLibrary: key, group: MODULE_ID,
      condition: (li) => { try { return Boolean(usable()) && actionsFor(peek(name, app, li), who()).includes(key); } catch { return false; } },
      callback: async (li) => { const doc = await load(peek(name, app, li)); if (doc) (await actions()).runAction(key, doc); }
    });
  }
}

function folderOf(li) { const el = li?.[0] ?? li; const id = el?.closest?.("[data-folder-id]")?.dataset?.folderId ?? el?.dataset?.folderId; return game.folders?.get(id) ?? null; }
function addFolderOptions(app, options) {
  if (!Array.isArray(options) || options.some((o) => o.trgSharedLibrary)) return;
  options.push({
    name: "TRGSL.menu.publishFolder", icon: '<i class="fa-solid fa-cloud-arrow-up"></i>', trgSharedLibrary: "folder", group: MODULE_ID,
    condition: (li) => { try { const f = folderOf(li); return Boolean(usable()) && Boolean(f) && DOCUMENTS.includes(f.type); } catch { return false; } },
    callback: async (li) => {
      const folder = folderOf(li); if (!folder) return;
      const docs = [...folder.contents, ...folder.getSubfolders(true).flatMap((f) => f.contents)];
      (await actions()).bulkPublish(docs, `${game.i18n.localize("TRGSL.menu.publishFolder")}: ${folder.name}`);
    }
  });
}

function addHeaderControl(app, controls) {
  try {
    const doc = app?.document;
    if (!usable() || !doc || !DOCUMENTS.includes(doc.documentName) || doc.parent || !Array.isArray(controls) || controls.some((c) => c.action === "trgslActions")) return;
    if (!actionsFor(doc, who()).length) return;
    controls.push({ action: "trgslActions", icon: "fa-solid fa-book-atlas", label: linkOf(doc) ? "TRGSL.menu.sheetLinked" : "TRGSL.menu.sheet", onClick: async () => (await actions()).chooseAction(doc), visible: true });
  } catch { /* a sheet without a document */ }
}

export function registerMenus() {
  for (const name of DOCUMENTS) Hooks.on(`get${name}ContextOptions`, (app, options) => addEntryOptions(name, app, options));
  Hooks.on("getFolderContextOptions", addFolderOptions);
  Hooks.on("getHeaderControlsApplicationV2", addHeaderControl);
}
