/**
 * Automation verification: what a test run observed, turned into an honest verdict.
 *
 * A test is Verified only when something was seen to happen: a roll card the system posted, hit points that moved,
 * a statistic that changed when an effect was switched. A field being present proves nothing and can never produce
 * "Verified" here: `verified()` refuses to be built without an observation.
 *
 * Pure. The running of the tests, in a sandbox inside Foundry, is automation-live.mjs.
 */
export const STATUS = Object.freeze(["verified", "partial", "failed", "unsupported", "untested"]);
export const AREAS = Object.freeze(["rolls", "defences", "effects", "magic", "other"]);

const make = (status, area, title, extra = {}) => ({ status, area, title, evidence: extra.evidence ?? "", detail: extra.detail ?? "", asked: extra.asked ?? [] });
export function verified(area, title, observation, extra = {}) {
  if (!observation || !String(observation).trim()) throw new Error("A test cannot be Verified without an observation.");
  return make("verified", area, title, { ...extra, evidence: String(observation) });
}
export const partial = (area, title, detail, extra = {}) => make("partial", area, title, { ...extra, detail });
export const failed = (area, title, detail, extra = {}) => make("failed", area, title, { ...extra, detail });
export const unsupported = (area, title, detail) => make("unsupported", area, title, { detail });
export const untested = (area, title, detail) => make("untested", area, title, { detail });

const n = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * A Strike made by the system for a sandbox copy.
 * @param {object} o  { name, card: {type, total, d20}|null, error, timedOut, refused: string[], asked: string[] }
 */
export function judgeAttack({ name, card = null, error = null, timedOut = false, refused = [], asked = [] }) {
  const title = `Attack: ${name}`;
  if (error) return failed("rolls", title, `The system stopped with an error: ${error}`, { asked });
  if (card && card.type === "attack" && n(card.total) !== null) return verified("rolls", title, `The system rolled the attack and posted its card: d20 ${card.d20 ?? "?"}, total ${card.total}.`, { asked });
  if (refused.length) return partial("rolls", title, `The system refused the Strike: ${refused.join(" ")}`, { asked });
  if (timedOut) return untested("rolls", title, "The system was still waiting for an answer when the test gave up. Make the attack by hand from a copy.");
  return partial("rolls", title, "The Strike ran without an error, but no attack card was posted.", { asked });
}

/**
 * Damage put through the system's own pipeline against a sandbox copy.
 * @param {object} o  { amount, plain: hpLost|null, typed: [{type, list, hpLost, steps}] }
 */
export function judgeDamage({ amount, plain, typed = [] }) {
  const out = [];
  if (plain === null || plain === undefined) out.push(untested("defences", "Damage reduces hit points", "The damage could not be applied."));
  else if (plain === amount) out.push(verified("defences", "Damage reduces hit points", `${amount} damage with defences ignored removed ${plain} hit points.`));
  else out.push(failed("defences", "Damage reduces hit points", `${amount} damage with defences ignored removed ${plain} hit points.`));
  for (const t of typed) {
    const label = { immunities: "Immunity", resistances: "Resistance", weaknesses: "Weakness" }[t.list]; const title = `${label}: ${t.type}`; const seen = `${amount} ${t.type} damage removed ${t.hpLost} hit points${t.steps ? ` (${t.steps})` : ""}.`;
    if (n(t.hpLost) === null) { out.push(untested("defences", title, "The damage could not be applied.")); continue; }
    // Another defence stopped the blow outright before this one could matter (immune to non-magical attacks, say): nothing was learned about this one.
    if (t.blocked) { out.push(untested("defences", title, `${seen} Another immunity stops this damage before the ${label.toLowerCase()} can be seen.`)); continue; }
    const ok = t.list === "immunities" ? t.hpLost === 0 : t.list === "resistances" ? t.hpLost < amount : t.hpLost > amount;
    out.push(ok ? verified("defences", title, seen) : failed("defences", title, `${seen} The creature lists this ${label.toLowerCase()}, and the system did not apply it.`));
  }
  return out;
}

export function judgeHealing({ amount, before, after, max }) {
  if (n(before) === null || n(after) === null) return untested("defences", "Healing restores hit points", "The healing could not be applied.");
  const expected = Math.min(max ?? Infinity, before + amount);
  return after === expected ? verified("defences", "Healing restores hit points", `Healing ${amount} took hit points from ${before} to ${after}.`) : failed("defences", "Healing restores hit points", `Healing ${amount} took hit points from ${before} to ${after}; ${expected} was expected.`);
}

/** A condition put on and taken off through the system. */
export function judgeCondition({ key, held, heldAfterRemoval, error = null }) {
  const title = `Condition applied and removed: ${key}`;
  if (error) return failed("effects", title, `The system stopped with an error: ${error}`);
  if (held && !heldAfterRemoval) return verified("effects", title, `The copy held "${key}" after it was applied and no longer held it once the effect was removed.`);
  if (!held) return failed("effects", title, `The condition was applied but the copy did not hold "${key}".`);
  return failed("effects", title, `The effect was removed but the copy still held "${key}".`);
}

/**
 * One switch thrown on a sandbox copy (an Active Effect disabled and enabled, an item unequipped and equipped), and what moved.
 * @param {object} o  { kind: "effect"|"equip", name, changed: [{label, off, on}], watched: number }
 */
export function judgeToggle({ kind, name, changed = [], watched = 0, error = null }) {
  const title = kind === "equip" ? `Equipping: ${name}` : `Active Effect: ${name}`;
  if (error) return failed("effects", title, `The system stopped with an error: ${error}`);
  if (changed.length) return verified("effects", title, changed.slice(0, 6).map((c) => `${c.label} ${c.off} → ${c.on}`).join("; ") + (changed.length > 6 ? `; and ${changed.length - 6} more` : ""));
  return partial("effects", title, kind === "equip" ? `Equipping it changed none of the ${watched} statistics watched. It may act only in play (a weapon, a held item) or need investing.` : `Switching it on changed none of the ${watched} values it names. It may apply only in a situation (a conditional bonus), which a test cannot set up.`);
}

/**
 * Which entries of an immunity, resistance or weakness list are damage types that can be dealt, and which are not.
 * An entry is a damage type only when it is exactly one (optionally with a number): "cold iron" is a material, not cold.
 */
export function listedDamageTypes(text, known) {
  const types = [...known].map((k) => String(k).toLowerCase()); const out = []; const skipped = [];
  const entries = String(text ?? "").replace(/\s*\([^)]*\)/g, "").split(/[,;]/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  for (const entry of entries) { const type = types.find((k) => entry === k || new RegExp(`^${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+\\d+$`).test(entry)); if (type) out.push(type); else skipped.push(entry); }
  return { types: [...new Set(out)], skipped };
}

/** What a run never attempts, and why. Said in every report so silence is not read as a pass. */
export const NOT_ATTEMPTED = Object.freeze([
  ["rolls", "Damage rolls, critical results and fumbles", "A critical or a fumble depends on the dice, and the damage roll follows a hit on a target. Neither can be forced without changing the system's own roll."],
  ["rolls", "Saves and area targeting", "A save is rolled in answer to an effect on a token, and an area needs a template on a scene. The sandbox has no scene."],
  ["rolls", "Reactions", "A reaction is offered to a person in answer to an event in play."],
  ["defences", "Damage reduction from armour", "Damage reduction is worked out by the Strike against a target on a scene."],
  ["effects", "Duration tracking", "Durations count rounds of a running encounter."],
  ["other", "Player execution and permissions", "This needs a player's own client. The run is made as the Gamesmaster."]
]);

export function summarise(tests) {
  const counts = Object.fromEntries(STATUS.map((s) => [s, 0])); for (const t of tests) counts[t.status] += 1;
  // The verdict: any failure fails; otherwise "verified" needs at least one thing seen to work and nothing half-seen; otherwise partial; nothing run at all is untested.
  const status = counts.failed ? "failed" : counts.verified && !counts.partial ? "verified" : counts.verified || counts.partial ? "partial" : counts.unsupported && !counts.untested ? "unsupported" : "untested";
  return { status, counts, tests };
}

/** Stored for an entry: the verdict, not the report. */
export const record = (summary, { by, at, system, revision }) => ({ status: summary.status, counts: summary.counts, by, at, system: system ?? null, revision: revision ?? null });
