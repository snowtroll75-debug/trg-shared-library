/**
 * The shared compendia: world compendia created by the module, grouped in one folder and locked.
 * World compendia live in the world's own data, so a module update never touches them and they
 * open offline. Official system and sourcebook packs are never written to.
 */
import { PACK_FOLDER_COLOUR, PACK_FOLDER_NAME, SHARED_PACKS, packCollection, packName } from "./constants.mjs";
import { log } from "./log.mjs";

/** Pure: which packs are missing, and which exist with the wrong document type. */
export function planPacks(existing) {
  const byId = new Map(existing.map((p) => [p.id, p]));
  const create = []; const mismatched = []; const present = [];
  for (const spec of SHARED_PACKS) {
    const found = byId.get(packCollection(spec.key));
    if (!found) create.push(spec);
    else if (found.type !== spec.type) mismatched.push({ spec, actual: found.type });
    else present.push(spec);
  }
  return { create, mismatched, present };
}

const ownership = () => ({ PLAYER: "NONE", TRUSTED: "NONE", ASSISTANT: "OBSERVER", GAMEMASTER: "OWNER" });

export function existingPacks() {
  return SHARED_PACKS.map((s) => game.packs.get(packCollection(s.key))).filter(Boolean)
    .map((p) => ({ id: p.collection, type: p.metadata.type, locked: p.locked, size: p.index?.size ?? 0 }));
}

async function ensureFolder() {
  let folder = game.folders.find((f) => f.type === "Compendium" && f.name === PACK_FOLDER_NAME);
  if (!folder) folder = await Folder.create({ name: PACK_FOLDER_NAME, type: "Compendium", color: PACK_FOLDER_COLOUR, sorting: "m" });
  return folder;
}

/**
 * Create whatever is missing; never duplicates, never deletes. Returns a report for the wizard.
 * A pack that exists with the wrong type is reported and left alone.
 */
export async function ensurePacks() {
  if (!game.user.isGM) throw new Error("Only a Gamesmaster can prepare the shared compendia.");
  const plan = planPacks(existingPacks());
  const Collection = foundry.documents.collections.CompendiumCollection;
  const folder = await ensureFolder();
  const created = [];
  for (const spec of plan.create) {
    const data = { type: spec.type, name: packName(spec.key), label: spec.label };
    if (spec.type === "Actor" || spec.type === "Item") data.system = game.system.id;
    await Collection.createCompendium(data);
    created.push(spec.key);
  }
  for (const spec of [...plan.create, ...plan.present]) {
    const pack = game.packs.get(packCollection(spec.key));
    if (!pack) continue;
    try {
      if (pack.folder?.id !== folder.id) await pack.setFolder(folder);
      if (!pack.locked || created.includes(spec.key)) await pack.configure({ locked: true, ownership: ownership() });
    } catch (error) { log.warn(`could not finish configuring ${spec.label}`, error); }
  }
  log.info(`shared compendia: ${created.length} created, ${plan.present.length} already present, ${plan.mismatched.length} with an unexpected type`);
  return { created, present: plan.present.map((s) => s.key), mismatched: plan.mismatched.map((m) => ({ key: m.spec.key, label: m.spec.label, expected: m.spec.type, actual: m.actual })) };
}

/** Run `fn` with a pack unlocked, and lock it again whatever happens. Used by the sync engine only. */
export async function withUnlocked(pack, fn) {
  const wasLocked = pack.locked;
  if (wasLocked) await pack.configure({ locked: false });
  try { return await fn(pack); } finally { if (wasLocked) await pack.configure({ locked: true }); }
}

/** A shared entry opened from its pack is for reading; edits belong on an imported copy. */
export function isSharedPack(collectionId) {
  return SHARED_PACKS.some((s) => packCollection(s.key) === collectionId);
}
