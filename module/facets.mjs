/**
 * The searchable facts of a shared document, read from fields TRG Prime really stores.
 * A fact appears only when the document has a value for it: the browser offers a filter only
 * where some entry has the fact, so nothing here is a guess or a placeholder.
 */
const text = (v) => String(v ?? "").trim();
const list = (v) => [...new Set((Array.isArray(v) ? v : text(v).split(/[,;]/)).map((x) => text(x)).filter((x) => x && x !== "-" && x !== "–"))];
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const put = (out, key, value) => { if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length) || value === false) return; out[key] = value; };

/** What can be filtered on, per kind of document. `type`: number (a range), list (one of), text (contains), flag (yes). */
export const FACETS = Object.freeze({
  creature: [["el", "Effective Level", "number"], ["dp", "Design Points", "number"], ["level", "Level", "number"], ["creatureType", "Creature type", "list"], ["race", "Race", "list"], ["size", "Size", "list"], ["traits", "Traits", "list"], ["immunities", "Immunities", "list"], ["resistances", "Resistances", "list"], ["weaknesses", "Weaknesses", "list"], ["spellcasting", "Casts spells", "flag"], ["tradition", "Tradition", "list"], ["movement", "Movement", "list"]],
  item: [["level", "Item level", "number"], ["price", "Price", "number"], ["category", "Category", "list"], ["weaponGroup", "Weapon group", "list"], ["damageType", "Damage type", "list"], ["traits", "Traits", "list"], ["runes", "Runes", "list"], ["slot", "Slot", "list"], ["quality", "Quality", "list"], ["material", "Material", "list"]],
  spell: [["pp", "Power Point cost", "number"], ["focus", "Needs a Focus", "flag"], ["tradition", "Tradition", "list"], ["category", "Category", "list"], ["availability", "Availability", "list"], ["specialist", "Specialist", "flag"], ["specialistClass", "Specialist class", "list"], ["traits", "Traits", "list"], ["save", "Defence or save", "list"], ["range", "Range", "text"], ["area", "Area", "text"], ["damageType", "Damage type", "list"], ["ap", "Action Point cost", "list"]],
  feat: [["level", "Level", "number"], ["category", "Category", "list"], ["class", "Class", "list"], ["race", "Race", "list"], ["archetype", "Archetype", "list"], ["prerequisites", "Prerequisites", "text"], ["traits", "Traits", "list"]]
});
export const KINDS = Object.freeze(Object.keys(FACETS));

export function kindOf(documentType, type) {
  if (documentType === "Actor") return ["npc", "character", "companion", "familiar"].includes(type) ? "creature" : null;
  if (documentType !== "Item") return null;
  if (type === "spell") return "spell";
  if (type === "feat" || type === "ability") return "feat";
  return ["weapon", "armour", "shield", "gear", "consumable", "ammunition"].includes(type) ? "item" : null;
}

/**
 * @param {string} documentType
 * @param {string} type
 * @param {object} doc   the document's data
 * @returns {object|null} `{ kind, ...facts }`, or null for a kind with nothing to filter on
 */
export function facetsOf(documentType, type, doc) {
  const kind = kindOf(documentType, type); if (!kind) return null;
  const s = doc?.system ?? {}; const out = { kind };
  if (kind === "creature") {
    const items = doc.items ?? []; const gm = s.gm ?? {}; const c = s.combat ?? {};
    put(out, "el", gm.challengeZero === true ? 0 : num(gm.challenge) > 0 ? num(gm.challenge) : null); put(out, "dp", num(gm.dp) > 0 ? num(gm.dp) : null); put(out, "level", num(s.identity?.level));
    put(out, "creatureType", list(items.filter((i) => i.type === "creature-type").map((i) => i.name)));
    put(out, "race", list(s.identity?.race)); put(out, "size", list(s.identity?.size)); put(out, "traits", list(s.details?.traits));
    for (const key of ["immunities", "resistances", "weaknesses"]) put(out, key, list(c[key]));
    const casts = items.some((i) => i.type === "spell") || Boolean(text(s.magic?.tradition)); put(out, "spellcasting", casts); put(out, "tradition", list(s.magic?.tradition));
    put(out, "movement", Object.entries(c.movement ?? {}).filter(([, v]) => num(v) > 0).map(([k]) => k));
  } else if (kind === "item") {
    put(out, "level", num(s.itemLevel)); put(out, "price", num(s.price)); put(out, "category", list(s.category)); put(out, "weaponGroup", type === "weapon" ? list(s.group) : []);
    put(out, "damageType", list(s.damageType)); put(out, "traits", list(s.traits)); put(out, "runes", list(s.runes)); put(out, "slot", list(s.slot)); put(out, "quality", list(s.quality)); put(out, "material", list(s.material));
  } else if (kind === "spell") {
    put(out, "pp", num(s.ppCost)); put(out, "focus", s.components?.focus === true); put(out, "tradition", list(s.tradition)); put(out, "category", list(s.category)); put(out, "availability", list(s.availability));
    put(out, "specialist", s.specialist === true); put(out, "specialistClass", list(s.specialistClass)); put(out, "traits", list(s.traits)); put(out, "save", list(s.defence));
    put(out, "range", text(s.range)); put(out, "area", text(s.area)); put(out, "damageType", list(s.damage?.type)); put(out, "ap", list(s.castAP === 0 ? "" : String(s.castAP ?? "")));
  } else {
    put(out, "level", num(s.level)); put(out, "category", list(s.category)); put(out, "class", list(s.sourceClass)); put(out, "race", list(s.sourceRace)); put(out, "archetype", list(s.sourceArchetype));
    put(out, "prerequisites", text(s.prerequisites)); put(out, "traits", list(s.traits));
  }
  return out;
}
