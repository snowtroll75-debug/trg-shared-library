/** How a document stands to the library. Reads flags only; safe to import before Foundry is ready. */
import { MODULE_ID } from "./constants.mjs";

/** The link a world document carries to its shared entry, if any. */
export const linkOf = (doc) => { const l = doc?.flags?.[MODULE_ID]?.link; return l?.id ? l : null; };
/** The record a shared compendium entry carries about itself. */
export const entryOf = (doc) => { const e = doc?.flags?.[MODULE_ID]?.entry; return e?.id ? e : null; };
export const isSharedPackDoc = (doc) => typeof doc?.pack === "string" && doc.pack.startsWith("world.shared-");

/** An item an actor in this world carries. (One inside a compendium's actor belongs to that compendium.) */
export const isCarried = (doc) => doc?.documentName === "Item" && doc.parent?.documentName === "Actor" && !doc.pack;
/** Not offered on a carried item: Update Local Copy would write over what its owner has done with it, and an automation test needs a document of its own. */
const NOT_CARRIED = ["updateLocal", "automation"];

export const ACTION_ICONS = Object.freeze({ publish: "fa-cloud-arrow-up", update: "fa-arrows-rotate", variant: "fa-code-branch", propose: "fa-paper-plane", updateLocal: "fa-file-arrow-down", import: "fa-file-import", favourite: "fa-star", view: "fa-book-open", compare: "fa-code-compare", dependencies: "fa-diagram-project", validate: "fa-clipboard-check", automation: "fa-vial-circle-check", history: "fa-clock-rotate-left", disconnect: "fa-link-slash", syncEntry: "fa-rotate" });
export const ALL_ACTIONS = Object.freeze(Object.keys(ACTION_ICONS));

/**
 * Which actions apply to a document. Pure.
 * - not linked: publish it, or check it;
 * - your own published document or variant: update it, and everything else;
 * - a Local Campaign Copy of someone's entry: never Update (it is not yours to replace), but Update
 *   Local Copy, Publish as Variant and Propose Update;
 * - an entry inside a shared compendium: read-only, so import a copy, history, dependencies.
 */
export function actionsFor(doc, options = {}) {
  if (doc?.parent && !isCarried(doc)) return [];
  const all = actionsOf(doc, options);
  return isCarried(doc) ? all.filter((key) => !NOT_CARRIED.includes(key)) : all;
}
function actionsOf(doc, { isGM, login = null, canPublish = true } = {}) {
  if (!isGM || !doc) return [];
  if (isSharedPackDoc(doc)) return ["import", "history", "dependencies", "favourite", "syncEntry"];
  const link = linkOf(doc);
  if (!link) return [...(canPublish ? ["publish"] : []), "dependencies", "validate", "automation"];
  const mine = link.role !== "copy" && (!link.author || !login || link.author === login);
  return [...(mine && canPublish ? ["update"] : []), "updateLocal", ...(canPublish ? ["variant"] : []), ...(!mine && canPublish ? ["propose"] : []), "view", "compare", "dependencies", "validate", "automation", "history", "disconnect"];
}

/** Stamp put on a document created from a shared compendium entry: it becomes an independent local copy that remembers where it came from. */
export function copyLinkFrom(entry, now = new Date().toISOString()) {
  return { id: entry.id, pack: entry.pack, revision: entry.revision, version: entry.version, checksum: entry.checksum, author: entry.author, role: "copy", at: now };
}
