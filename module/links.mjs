/** How a document stands to the library. Reads flags only; safe to import before Foundry is ready. */
import { MODULE_ID } from "./constants.mjs";

/** The link a world document carries to its shared entry, if any. */
export const linkOf = (doc) => { const l = doc?.flags?.[MODULE_ID]?.link; return l?.id ? l : null; };
/** The record a shared compendium entry carries about itself. */
export const entryOf = (doc) => { const e = doc?.flags?.[MODULE_ID]?.entry; return e?.id ? e : null; };
export const isSharedPackDoc = (doc) => typeof doc?.pack === "string" && doc.pack.startsWith("world.shared-");

export const ACTION_ICONS = Object.freeze({ publish: "fa-cloud-arrow-up", update: "fa-arrows-rotate", variant: "fa-code-branch", view: "fa-book-open", compare: "fa-code-compare", dependencies: "fa-diagram-project", validate: "fa-clipboard-check", history: "fa-clock-rotate-left", disconnect: "fa-link-slash", syncEntry: "fa-rotate" });
export const ALL_ACTIONS = Object.freeze(Object.keys(ACTION_ICONS));

/**
 * Which actions apply to a document. Pure.
 * - not linked: publish it, or check it;
 * - your own published document or variant: update it, and everything else;
 * - a copy imported from someone's entry: no Update (it is not yours to replace), but Publish as Variant;
 * - an entry inside a shared compendium: read-only, so history, dependencies and a fresh download.
 */
export function actionsFor(doc, { isGM, login = null, canPublish = true } = {}) {
  if (!isGM || !doc) return [];
  if (isSharedPackDoc(doc)) return ["history", "dependencies", "syncEntry"];
  const link = linkOf(doc);
  if (!link) return [...(canPublish ? ["publish"] : []), "dependencies", "validate"];
  const mine = link.role !== "copy" && (!link.author || !login || link.author === login);
  return [...(mine && canPublish ? ["update"] : []), ...(canPublish ? ["variant"] : []), "view", "compare", "dependencies", "validate", "history", "disconnect"];
}

/** Stamp put on a document created from a shared compendium entry: it becomes an independent local copy that remembers where it came from. */
export function copyLinkFrom(entry, now = new Date().toISOString()) {
  return { id: entry.id, pack: entry.pack, revision: entry.revision, version: entry.version, checksum: entry.checksum, author: entry.author, role: "copy", at: now };
}
