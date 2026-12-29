/**
 * Context-menu and sheet-header entries. Gamesmasters only; each entry appears only where it applies.
 * Registered while the module loads (directories build their menus before `ready`), so this file
 * imports nothing heavy: the actions themselves load when one is chosen.
 */
import { MODULE_ID } from "./constants.mjs";
import { ACTION_ICONS, actionsFor, isCarried, linkOf } from "./links.mjs";

const DOCUMENTS = ["Actor", "Item", "JournalEntry", "RollTable", "Scene", "Macro"];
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

/**
 * A directory's context menu is already long (the core, Fiends & Fables, Echoes of Steel and the Codex all add to
 * it) and Foundry clips a menu taller than the window. So the menu carries the actions that start something, and
 * one "Shared Library…" entry that opens the full list for the document: every action stays one click further.
 */
const DIRECT = ["publish", "update", "updateLocal", "variant", "import"];
function addEntryOptions(name, app, options) {
  if (!Array.isArray(options) || options.some((o) => o.trgSharedLibrary)) return;
  const applies = (li) => { try { return usable() ? actionsFor(peek(name, app, li), who()) : []; } catch { return []; } };
  for (const key of DIRECT) {
    options.push({
      name: `TRGSL.menu.${key}`, icon: `<i class="fa-solid ${ACTION_ICONS[key]}"></i>`, trgSharedLibrary: key,
      condition: (li) => applies(li).includes(key),
      callback: async (li) => { const doc = await load(peek(name, app, li)); if (doc) (await actions()).runAction(key, doc); }
    });
  }
  options.push({
    name: "TRGSL.menu.more", icon: '<i class="fa-solid fa-book-atlas"></i>', trgSharedLibrary: "more",
    condition: (li) => applies(li).some((k) => !DIRECT.includes(k)),
    callback: async (li) => { const doc = await load(peek(name, app, li)); if (doc) (await actions()).chooseAction(doc); }
  });
}

function folderOf(li) { const el = li?.[0] ?? li; const id = el?.closest?.("[data-folder-id]")?.dataset?.folderId ?? el?.dataset?.folderId; return game.folders?.get(id) ?? null; }
function addFolderOptions(app, options) {
  if (!Array.isArray(options) || options.some((o) => o.trgSharedLibrary)) return;
  options.push({
    name: "TRGSL.menu.publishFolder", icon: '<i class="fa-solid fa-cloud-arrow-up"></i>', trgSharedLibrary: "folder",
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
    if (!usable() || !doc || !DOCUMENTS.includes(doc.documentName) || (doc.parent && !isCarried(doc)) || !Array.isArray(controls) || controls.some((c) => c.action === "trgslActions")) return;
    if (!actionsFor(doc, who()).length) return;
    controls.push({ action: "trgslActions", icon: "fa-solid fa-book-atlas", label: linkOf(doc) ? "TRGSL.menu.sheetLinked" : "TRGSL.menu.sheet", onClick: async () => (await actions()).chooseAction(doc), visible: true });
  } catch { /* a sheet without a document */ }
}

/**
 * An item row on a TRG Prime actor sheet (the core's hook, from 3.721.122): the same entries, for the item as it is carried.
 * On an older core the hook never fires, and the item's own sheet still has its Shared Library button.
 */
function addCarriedOptions(sheet, options) {
  if (!Array.isArray(options) || options.some((o) => o.trgSharedLibrary)) return;
  const itemOf = (li) => { const el = li?.[0] ?? li; return sheet?.document?.items?.get(el?.closest?.("[data-item-id]")?.dataset?.itemId) ?? null; };
  const applies = (li) => { try { return usable() ? actionsFor(itemOf(li), who()) : []; } catch { return []; } };
  for (const key of DIRECT) options.push({
    label: `TRGSL.menu.${key}`, icon: `<i class="fa-solid ${ACTION_ICONS[key]}"></i>`, trgSharedLibrary: key,
    visible: (li) => applies(li).includes(key),
    onClick: async (event, li) => { const doc = itemOf(li); if (doc) (await actions()).runAction(key, doc); }
  });
  options.push({
    label: "TRGSL.menu.more", icon: '<i class="fa-solid fa-book-atlas"></i>', trgSharedLibrary: "more",
    visible: (li) => applies(li).some((k) => !DIRECT.includes(k)),
    onClick: async (event, li) => { const doc = itemOf(li); if (doc) (await actions()).chooseAction(doc); }
  });
}

export function registerMenus() {
  Hooks.on("getTRGActorItemContextOptions", addCarriedOptions);
  for (const name of DOCUMENTS) Hooks.on(`get${name}ContextOptions`, (app, options) => addEntryOptions(name, app, options));
  Hooks.on("getFolderContextOptions", addFolderOptions);
  Hooks.on("getHeaderControlsApplicationV2", addHeaderControl);
}
