import { DEFAULT_CONNECTION, MODULE_ID } from "./constants.mjs";

/**
 * Every setting, as data. `scope: "world"` is shared by the world's Gamesmasters and holds nothing
 * secret (world settings reach every connected client); `scope: "client"` is this browser only.
 * Credentials are in neither: see auth.mjs.
 */
export const SETTINGS = Object.freeze([
  // --- shown in Configure Settings ---
  { key: "enabled", scope: "world", type: "Boolean", default: true, config: true },
  { key: "autoSync", scope: "world", type: "Boolean", default: true, config: true },
  { key: "syncMinutes", scope: "world", type: "Number", default: 15, config: true, range: { min: 5, max: 240, step: 5 } },
  { key: "downloadNew", scope: "world", type: "Boolean", default: true, config: true },
  { key: "applyApprovedUpdates", scope: "world", type: "Boolean", default: true, config: true },
  { key: "downloadArtwork", scope: "world", type: "Boolean", default: true, config: true },
  { key: "dependencyChecks", scope: "world", type: "Boolean", default: true, config: true },
  { key: "validation", scope: "world", type: "Boolean", default: true, config: true },
  { key: "autoPublish", scope: "world", type: "Boolean", default: false, config: true },
  { key: "updateWorldDocuments", scope: "world", type: "Boolean", default: false, config: true },
  { key: "localDeletion", scope: "world", type: "Boolean", default: false, config: true },
  { key: "includeGmNotes", scope: "world", type: "Boolean", default: false, config: true },
  { key: "playerManagement", scope: "world", type: "Boolean", default: false, config: true },
  { key: "loginCheck", scope: "client", type: "Boolean", default: true, config: true, gmOnly: true },
  { key: "notifications", scope: "client", type: "Boolean", default: true, config: true, gmOnly: true },
  { key: "debug", scope: "client", type: "Boolean", default: false, config: true, gmOnly: true },
  // --- set by the wizard ---
  { key: "repoOwner", scope: "world", type: "String", default: DEFAULT_CONNECTION.repoOwner, config: false },
  { key: "repoName", scope: "world", type: "String", default: DEFAULT_CONNECTION.repoName, config: false },
  { key: "repoBranch", scope: "world", type: "String", default: DEFAULT_CONNECTION.repoBranch, config: false },
  { key: "relayUrl", scope: "world", type: "String", default: DEFAULT_CONNECTION.relayUrl, config: false },
  { key: "clientId", scope: "world", type: "String", default: DEFAULT_CONNECTION.clientId, config: false },
  { key: "contributorName", scope: "world", type: "String", default: "", config: false },
  { key: "setupComplete", scope: "world", type: "Boolean", default: false, config: false },
  { key: "dataVersion", scope: "world", type: "Number", default: 0, config: false },
  // --- kept by the sync engine and the publisher; none holds content or credentials ---
  { key: "jobLock", scope: "world", type: "Object", default: {}, config: false },
  { key: "validationAcks", scope: "world", type: "Object", default: {}, config: false },
  { key: "automationResults", scope: "world", type: "Object", default: {}, config: false },
  { key: "publishQueue", scope: "world", type: "Array", default: [], config: false },
  { key: "syncHistory", scope: "world", type: "Array", default: [], config: false },
  // --- this Gamesmaster's own: favourites, and which proposal decisions they have already been told about ---
  { key: "favourites", scope: "client", type: "Array", default: [], config: false },
  { key: "savedSearches", scope: "client", type: "Array", default: [], config: false },
  { key: "proposalsSeen", scope: "client", type: "Object", default: {}, config: false }
]);

const TYPES = { Boolean, Number, String, Object, Array };

/** Register with Foundry. `isGM` hides the Gamesmaster's client settings from players' menus. */
export function registerSettings(settings, { isGM, localize = (k) => k }) {
  for (const s of SETTINGS) {
    const data = { scope: s.scope, type: TYPES[s.type], default: s.default, config: s.config && (!s.gmOnly || isGM) };
    if (data.config) { data.name = localize(`TRGSL.setting.${s.key}.name`); data.hint = localize(`TRGSL.setting.${s.key}.hint`); }
    if (s.range) data.range = s.range;
    settings.register(MODULE_ID, s.key, data);
  }
}

export const getSetting = (key) => globalThis.game.settings.get(MODULE_ID, key);
export const setSetting = (key, value) => globalThis.game.settings.set(MODULE_ID, key, value);

/** The relay must be HTTPS (or a local test address). */
export function validRelayUrl(value) {
  try { const u = new URL(String(value)); return u.protocol === "https:" || ["localhost", "127.0.0.1"].includes(u.hostname); } catch { return false; }
}
export const validClientId = (value) => /^(Iv1\.[A-Za-z0-9]{16}|Iv23[A-Za-z0-9]{16}|Ov23[A-Za-z0-9]{16})$/.test(String(value ?? "").trim());
export const validRepoPart = (value) => /^[A-Za-z0-9_.-]{1,100}$/.test(String(value ?? "").trim());
