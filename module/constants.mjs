/** Identifiers and fixed tables. No Foundry globals here, so Node tests can import it. */
export const MODULE_ID = "trg-shared-library";
export const MODULE_TITLE = "TRG Prime – Shared Library";
export const SYSTEM_ID = "trg-prime";
export const MIN_FOUNDRY_GENERATION = 14;
export const MIN_SYSTEM_VERSION = "3.721.42";
export const DATA_VERSION = 1;
export const GITHUB_API = "https://api.github.com";
export const DEVICE_VERIFY_URL = "https://github.com/login/device";

/**
 * The library this build connects to. All five values are public by design (a client ID is not a
 * secret, and the relay holds none), so a new Gamesmaster only has to sign in. The wizard's
 * Repository step still lets an administrator point a world somewhere else.
 */
export const DEFAULT_CONNECTION = Object.freeze({
  repoOwner: "snowtroll75-debug",
  repoName: "trg-shared-library-data",
  repoBranch: "main",
  clientId: "Iv23liZvObyqRGLGSAzj",
  relayUrl: "https://trarisgames.co.uk/shared-library/relay.php"
});

/** Local storage key of the signed-in GM's credentials. Never a world setting. */
export const AUTH_STORAGE_KEY = `${MODULE_ID}.auth.v1`;

/** Persistent user-data folder for artwork, outside every module folder. */
export const ASSET_ROOT = "trg-shared-library/assets";

export const PACK_FOLDER_NAME = MODULE_TITLE;
export const PACK_FOLDER_COLOUR = "#4b1019";

/**
 * The shared compendia. `key` is permanent (the repository folder and the pack name derive from it).
 * `types` are the TRG Prime document sub-types a pack holds; `tag` narrows a type shared by two packs.
 * The system has no merchant actor type and no archetype, rune, formula or magical-item item type,
 * so those packs hold the actual equivalents (see docs/DEVELOPER_GUIDE.md).
 */
export const SHARED_PACKS = Object.freeze([
  // Before NPCs, so a character is offered this first. NPCs still accepts characters: entries filed there before 0.11.0, or an NPC built on a character sheet.
  { key: "pcs", label: "Shared PCs", type: "Actor", repo: "actors/pcs", types: ["character"] },
  { key: "npcs", label: "Shared NPCs", type: "Actor", repo: "actors/npcs", types: ["npc", "character", "companion", "familiar"] },
  { key: "bestiary", label: "Shared Bestiary", type: "Actor", repo: "actors/creatures", types: ["npc"], tag: "creature" },
  { key: "merchants", label: "Shared Merchants", type: "Actor", repo: "actors/merchants", types: ["npc"], tag: "merchant" },
  { key: "weapons", label: "Shared Weapons", type: "Item", repo: "items/weapons", types: ["weapon", "ammunition"] },
  { key: "armour", label: "Shared Armour", type: "Item", repo: "items/armour", types: ["armour"] },
  { key: "shields", label: "Shared Shields", type: "Item", repo: "items/shields", types: ["shield"] },
  { key: "equipment", label: "Shared Equipment", type: "Item", repo: "items/equipment", types: ["gear"] },
  { key: "consumables", label: "Shared Consumables", type: "Item", repo: "items/consumables", types: ["consumable", "affliction"] },
  { key: "magical-items", label: "Shared Magical Items", type: "Item", repo: "items/magical-items", types: ["weapon", "armour", "shield", "gear", "consumable", "ammunition"], tag: "magical" },
  { key: "runes", label: "Shared Runes", type: "Item", repo: "items/runes", types: ["gear"], tag: "rune" },
  { key: "spells", label: "Shared Spells", type: "Item", repo: "items/spells", types: ["spell"] },
  { key: "feats", label: "Shared Feats", type: "Item", repo: "items/feats", types: ["feat"] },
  { key: "abilities", label: "Shared Abilities", type: "Item", repo: "items/abilities", types: ["ability", "skill", "creature-type"] },
  { key: "backgrounds", label: "Shared Backgrounds", type: "Item", repo: "items/backgrounds", types: ["background", "origin"] },
  { key: "races", label: "Shared Races", type: "Item", repo: "items/races", types: ["race"] },
  { key: "heritages", label: "Shared Heritages", type: "Item", repo: "items/heritages", types: ["heritage"] },
  { key: "classes", label: "Shared Classes", type: "Item", repo: "items/classes", types: ["class", "divine-aspect", "wizard-school"] },
  { key: "archetypes", label: "Shared Archetypes", type: "Item", repo: "items/archetypes", types: ["feat"], tag: "archetype" },
  { key: "formulas", label: "Shared Formulas", type: "Item", repo: "items/formulas", types: ["gear"], tag: "formula" },
  { key: "journals", label: "Shared Journals", type: "JournalEntry", repo: "journals", types: [] },
  { key: "tables", label: "Shared Roll Tables", type: "RollTable", repo: "tables", types: [] },
  { key: "scenes", label: "Shared Scenes", type: "Scene", repo: "scenes", types: [] },
  { key: "macros", label: "Shared Macros", type: "Macro", repo: "macros", types: [] }
]);

export const packName = (key) => `shared-${key}`;
export const packCollection = (key) => `world.${packName(key)}`;

/** TRG modules the library recognises. IDs are the installed ones, never inferred from titles. */
export const KNOWN_SOURCEBOOKS = Object.freeze([
  { id: "fiends-and-fables-prime", title: "Fiends & Fables Prime" },
  { id: "trg-eldritch-arts", title: "Eldritch Arts" },
  { id: "trg-inner-tempest", title: "Inner Tempest" },
  { id: "trg-pillars-of-faith", title: "Pillars of Faith" },
  { id: "trg-echoes-of-steel", title: "Echoes of Steel" },
  { id: "trg-dreams-and-shadows", title: "Dreams & Shadows" },
  { id: "trg-prime-codex", title: "Codex" },
  { id: "trg-alchemist-maps", title: "Alchemist Maps" },
  { id: "vhalendar-crownheart-wakes", title: "Vhalendar: The Crownheart Wakes" }
]);

/** Compare dotted versions numerically. Returns -1, 0 or 1. */
export function compareVersions(a, b) {
  const pa = String(a ?? "").replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b ?? "").replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}
