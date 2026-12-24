import { KNOWN_SOURCEBOOKS, MIN_FOUNDRY_GENERATION, MIN_SYSTEM_VERSION, SYSTEM_ID, compareVersions } from "./constants.mjs";

/** Pure: is this Foundry and this system something the library supports? */
export function checkCompatibility({ generation, systemId, systemVersion }) {
  const problems = [];
  if (!(Number(generation) >= MIN_FOUNDRY_GENERATION)) problems.push({ code: "foundry", text: `Foundry VTT version ${MIN_FOUNDRY_GENERATION} or later is needed; this is version ${generation}.` });
  if (systemId !== SYSTEM_ID) problems.push({ code: "system", text: `This world uses the system "${systemId}". The Shared Library works only with TRG Prime.` });
  else if (compareVersions(systemVersion, MIN_SYSTEM_VERSION) < 0) problems.push({ code: "systemVersion", text: `TRG Prime ${MIN_SYSTEM_VERSION} or later is needed; this is ${systemVersion}. Update the system, then reload.` });
  return { ok: problems.length === 0, problems };
}

/** Pure: which TRG modules are installed and active, by their real IDs. */
export function detectSourcebooks(modules) {
  const known = KNOWN_SOURCEBOOKS.map((book) => {
    const found = modules.find((m) => m.id === book.id);
    return { ...book, installed: Boolean(found), active: Boolean(found?.active), version: found?.version ?? null };
  });
  const knownIds = new Set(KNOWN_SOURCEBOOKS.map((b) => b.id));
  // Any other active module that declares TRG Prime as its system is listed too, so a future sourcebook is not missed.
  const others = modules.filter((m) => !knownIds.has(m.id) && m.active && m.systems?.includes(SYSTEM_ID) && m.id !== "trg-shared-library")
    .map((m) => ({ id: m.id, title: m.title, installed: true, active: true, version: m.version, unrecognised: true }));
  return [...known, ...others];
}

export function liveCompatibility() {
  return checkCompatibility({ generation: game.release?.generation, systemId: game.system?.id, systemVersion: game.system?.version });
}

export function liveSourcebooks() {
  const modules = [...game.modules.values()].map((m) => ({
    id: m.id, title: m.title, active: m.active, version: m.version,
    systems: [...(m.relationships?.systems ?? [])].map((s) => s.id)
  }));
  return detectSourcebooks(modules);
}
