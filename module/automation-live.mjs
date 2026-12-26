/**
 * Runs automation tests for one document in a sandbox, through the system's own workflows.
 *
 * THE SANDBOX. Two temporary actors are made in their own folder from a copy of the document's data: the subject and a
 * target. Every test acts on those two and nothing else. The document itself, every other actor, the scene and any running
 * encounter are never touched. Roll cards are posted privately to the Gamesmaster and deleted afterwards, with the two
 * actors and the folder, whatever happens (the clean-up is in a `finally`).
 *
 * Where the system asks a question (which damage type, which option) the run answers with the dialog's default button and
 * records what was asked. Where it would need a scene, a target token, a turn of combat or a player, nothing is attempted
 * and the report says so.
 */
import { MODULE_ID } from "./constants.mjs";
import { failed, judgeAttack, judgeCondition, judgeDamage, judgeHealing, judgeToggle, listedDamageTypes, NOT_ATTEMPTED, record, summarise, unsupported, untested } from "./automation.mjs";
import { getSetting, setSetting } from "./settings.mjs";
import { redact } from "./log.mjs";

const SANDBOX_FOLDER = "Shared Library test sandbox (temporary)";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (o, path) => foundry.utils.getProperty(o, path);
const helpers = () => game.trgPrime?.modules?.helpers ?? null;
const hp = (actor) => Number(actor.system?.resources?.hp?.value);
const hpMax = (actor) => Number(actor.system?.resources?.hp?.max);

/** Statistics watched when an item is equipped: a change in any of them is the system reacting to the item. */
const WATCH = [["Defence", "system.combat.defence.total"], ["Armour DR", "system.combat.armour.dr"], ["Shield DR", "system.combat.shield.dr"], ["Attack", "system.combat.attack.total"], ["Initiative", "system.combat.initiative.total"], ["Fortitude", "system.combat.saves.fortitude.total"], ["Reflex", "system.combat.saves.reflex.total"], ["Will", "system.combat.saves.will.total"], ["Armour check penalty", "system.combat.acp.total"], ["Land speed", "system.combat.movement.land"], ["Hit Points", "system.resources.hp.max"], ["Power Points", "system.resources.pp.max"]];
const show = (v) => (v === undefined || v === null ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Answer the system's questions with each dialog's default button while `task` runs; give up after `ms`. */
async function attended(task, { ms = 15000, asked = [] } = {}) {
  const known = new Set(foundry.applications.instances.keys()); let done = false; let timedOut = false; let error = null; let value;
  const running = Promise.resolve().then(task).then((v) => { value = v; }, (e) => { error = e; }).finally(() => { done = true; });
  const started = Date.now(); let answered = 0;
  while (!done) {
    await wait(250);
    if (done) break;
    if (Date.now() - started > ms) { timedOut = true; break; }
    for (const app of [...foundry.applications.instances.values()]) {
      if (known.has(app.id) || !(app instanceof foundry.applications.api.DialogV2) || !app.rendered) continue;
      known.add(app.id);
      const buttons = [...app.element.querySelectorAll(".form-footer button, footer button")].filter((b) => !b.disabled);
      const choice = buttons.find((b) => b.autofocus || b.classList.contains("default")) ?? buttons[0];
      if (!choice || answered >= 6) { await app.close().catch(() => {}); continue; }
      asked.push(`"${app.title}": ${choice.innerText.trim() || choice.dataset.action}`); answered += 1; choice.click();
    }
  }
  if (timedOut) for (const app of [...foundry.applications.instances.values()]) if (!known.has(app.id) || (app instanceof foundry.applications.api.DialogV2 && Date.now() - started > ms)) { if (app instanceof foundry.applications.api.DialogV2) await app.close().catch(() => {}); }
  if (!timedOut) await running;
  return { value, error: error ? redact(String(error?.message ?? error)).slice(0, 240) : null, timedOut, asked };
}

function damageTypesListed(actor) {
  const known = Object.keys(CONFIG.TRG?.DAMAGE_TYPES ?? game.trgPrime?.config?.DAMAGE_TYPES ?? {}); const out = []; const skipped = [];
  for (const list of ["immunities", "resistances", "weaknesses"]) { const r = listedDamageTypes(actor.system?.combat?.[list], known); for (const type of r.types) out.push({ list, type }); for (const entry of r.skipped) skipped.push({ list, entry }); }
  return { out, skipped };
}

/**
 * @param {Document} doc  an Actor or Item, in the world or in a shared compendium
 * @returns {Promise<{summary: object, record: object}>}
 */
export async function runAutomation(doc, { onProgress = () => {} } = {}) {
  const H = helpers(); const tests = []; const add = (t) => { if (Array.isArray(t)) tests.push(...t); else tests.push(t); };
  const finish = () => { const summary = summarise(tests); const session = game.modules.get(MODULE_ID)?.api?.session?.() ?? {}; return { summary, record: record(summary, { by: session.login ?? game.user.name, at: new Date().toISOString(), system: game.system.version, revision: doc.flags?.[MODULE_ID]?.entry?.revision ?? doc.flags?.[MODULE_ID]?.link?.revision ?? null }) }; };
  if (!game.user.isGM) throw new Error("Only a Gamesmaster can run automation tests.");
  if (!["Actor", "Item"].includes(doc.documentName)) { add(unsupported("other", `${doc.documentName}: nothing to exercise`, "Scenes, journals, tables and macros have no rolls or effects for the system to carry out. A macro is never run by the library.")); return finish(); }
  if (!H) { add(untested("other", "The system's workflows", "TRG Prime's module helpers are not available, so nothing could be exercised.")); return finish(); }

  const created = { actors: [], folder: null, messages: [] }; const notices = [];
  const modeBefore = game.settings.get("core", "messageMode"); const noteBefore = { warn: ui.notifications.warn, error: ui.notifications.error, info: ui.notifications.info };
  const hook = Hooks.on("createChatMessage", (message) => { created.messages.push(message); });
  try {
    // Roll cards go to the Gamesmaster alone, and the system's notices are collected instead of shown.
    await game.settings.set("core", "messageMode", "gm");
    for (const level of ["warn", "error", "info"]) ui.notifications[level] = (message) => { notices.push({ level, message: String(message?.message ?? message) }); return null; };

    onProgress("sandbox");
    created.folder = await Folder.create({ name: SANDBOX_FOLDER, type: "Actor" });
    const flag = { [MODULE_ID]: { sandbox: true } };
    const base = doc.documentName === "Actor" ? doc.toObject() : { name: "Test bearer", type: "npc", items: [doc.toObject()] };
    delete base._id; base.folder = created.folder.id; base.ownership = { default: 0 }; base.flags = { ...(base.flags ?? {}), ...flag }; if (base.flags[MODULE_ID]) base.flags[MODULE_ID] = { sandbox: true };
    if (base.prototypeToken) base.prototypeToken.actorLink = false;
    const subject = await Actor.create({ ...foundry.utils.deepClone(base), name: `[sandbox] ${base.name}` }, { trgSharedLibrarySync: true });
    created.actors.push(subject);
    const target = await Actor.create({ ...foundry.utils.deepClone(base), name: `[sandbox target] ${base.name}` }, { trgSharedLibrarySync: true });
    created.actors.push(target);
    const isCreature = doc.documentName === "Actor";

    // --- Attacks ---
    const weapons = subject.items.filter((i) => i.type === "weapon").slice(0, 8);
    for (const weapon of weapons) {
      onProgress(`attack: ${weapon.name}`);
      const seenBefore = created.messages.length; const noticesBefore = notices.length;
      const run = await attended(() => H.rollWeaponAttack(subject, weapon, { skipTargetPrompt: true }));
      await wait(400);
      const card = created.messages.slice(seenBefore).map((m) => ({ check: m.flags?.["trg-prime"]?.check, roll: m.rolls?.[0] })).find((c) => c.check?.type === "attack");
      add(judgeAttack({ name: weapon.name, card: card ? { type: "attack", total: card.check.total, d20: card.roll?.dice?.[0]?.total ?? card.roll?.total ?? null } : null, error: run.error, timedOut: run.timedOut, refused: notices.slice(noticesBefore).filter((x) => x.level !== "info").map((x) => x.message), asked: run.asked }));
    }
    if (subject.items.filter((i) => i.type === "weapon").length > 8) add(untested("rolls", "Further attacks", "Only the first eight weapons are exercised."));

    // --- Damage, defences and healing: on the target copy ---
    if (isCreature && Number.isFinite(hpMax(target)) && hpMax(target) > 0) {
      onProgress("damage and defences");
      const amount = Math.max(1, Math.min(10, Math.floor(hpMax(target) / 4)));
      const reset = () => target.update({ "system.resources.hp.value": hpMax(target) }, { trgSharedLibrarySync: true });
      const deal = async (options) => { await reset(); const before = hp(target); const run = await attended(() => H.applyTypedDamage(target, { amount, sourceName: "Shared Library test", ...options })); if (run.error || run.timedOut) return { hpLost: null, steps: run.error ?? "no answer" }; return { hpLost: before - hp(target), immune: Boolean(run.value?.packet?.immune), steps: (run.value?.packet?.steps ?? []).join("; ").slice(0, 160) }; };
      const plain = await deal({ type: "", ignoreDefences: true });
      const { out: listed, skipped } = damageTypesListed(target); const typed = [];
      for (const { list, type } of listed.slice(0, 12)) {
        let r = await deal({ type });
        // A resistance or weakness that met an unrelated immunity (to non-magical attacks, for one) is tried again as magical damage; if it is still stopped, nothing can be said about it.
        if (list !== "immunities" && r.hpLost === 0 && r.immune) { r = await deal({ type, magical: true }); if (r.hpLost === 0 && r.immune) r.blocked = true; }
        typed.push({ list, type, ...r });
      }
      add(judgeDamage({ amount, plain: plain.hpLost, typed }));
      if (skipped.length) add(untested("defences", `Immunities, resistances and weaknesses that are not damage types (${skipped.length})`, `${skipped.map((x) => x.entry).join(", ")}. These are conditions, traits, materials or wider groups, so dealing damage of a type does not test them.`));
      // Healing: from a wounded copy.
      await reset(); await target.update({ "system.resources.hp.value": Math.max(0, hpMax(target) - amount) }, { trgSharedLibrarySync: true });
      const before = hp(target); const healBy = Math.max(1, Math.floor(amount / 2));
      const heal = await attended(() => H.healActor(target, healBy, { magical: true, direct: true }));
      add(heal.error || heal.timedOut ? untested("defences", "Healing restores hit points", heal.error ?? "The system asked a question.") : judgeHealing({ amount: healBy, before, after: hp(target), max: hpMax(target) }));
      // A condition, put on and taken off.
      onProgress("conditions");
      // Prone (no value) and Sickened 1 (a valued condition): both stay on an actor outside an encounter, so holding them can be observed.
      for (const [key, label, value] of [["prone", "Prone", null], ["sickened", "Sickened", 1]]) {
        if (target.isImmuneToCondition?.(key)) { add(untested("effects", `Condition applied and removed: ${key}`, "The creature is immune to this condition, so there is nothing to see.")); continue; }
        const cond = await attended(async () => { await H.applyConditionTags(target, [{ key, label, value }], { direct: true }); await wait(200); const held = Boolean(target.hasCondition(key)); const effects = target.effects.filter((e) => e.statuses?.has?.(key)).map((e) => e.id); if (effects.length) await target.deleteEmbeddedDocuments("ActiveEffect", effects, { trgSharedLibrarySync: true }); return { held, after: Boolean(target.hasCondition(key)) }; });
        add(cond.error || cond.timedOut ? judgeCondition({ key, held: false, heldAfterRemoval: false, error: cond.error ?? "The system asked a question." }) : judgeCondition({ key, held: cond.value.held, heldAfterRemoval: cond.value.after }));
      }
    } else if (isCreature) add(untested("defences", "Damage, defences and healing", "The copy has no hit points to work with."));

    // --- Active Effects on the document's items: switched off, then on ---
    onProgress("effects");
    const owners = [subject, ...subject.items.contents];
    let effectCount = 0;
    for (const owner of owners) for (const effect of owner.effects.contents) {
      const changes = (effect.changes ?? effect.system?.changes ?? []).filter((c) => String(c.key ?? "").startsWith("system."));
      if (!changes.length || effectCount >= 20) continue; effectCount += 1;
      const name = `${owner === subject ? "" : `${owner.name} → `}${effect.name}`;
      try {
        await effect.update({ disabled: true }, { trgSharedLibrarySync: true }); const off = changes.map((c) => get(subject, c.key));
        await effect.update({ disabled: false }, { trgSharedLibrarySync: true }); const on = changes.map((c) => get(subject, c.key));
        add(judgeToggle({ kind: "effect", name, watched: changes.length, changed: changes.map((c, i) => ({ label: c.key.replace(/^system\./, ""), off: show(off[i]), on: show(on[i]) })).filter((c) => c.off !== c.on) }));
      } catch (error) { add(judgeToggle({ kind: "effect", name, error: redact(error.message) })); }
    }

    // --- Equipment: unequipped, then equipped ---
    const gear = subject.items.filter((i) => ["armour", "shield"].includes(i.type) || (i.type === "gear" && "equipped" in (i.system ?? {}) && i.effects.size)).slice(0, 10);
    for (const item of gear) {
      onProgress(`equipment: ${item.name}`);
      try {
        const invest = "invested" in (item.system ?? {}) ? { "system.invested": true } : {};
        await item.update({ "system.equipped": false }, { trgSharedLibrarySync: true }); const off = WATCH.map(([, p]) => get(subject, p));
        const run = await attended(() => item.update({ "system.equipped": true, ...invest }, { trgSharedLibrarySync: true })); const on = WATCH.map(([, p]) => get(subject, p));
        add(judgeToggle({ kind: "equip", name: item.name, watched: WATCH.length, error: run.error, changed: WATCH.map(([label], i) => ({ label, off: show(off[i]), on: show(on[i]) })).filter((c) => c.off !== c.on) }));
      } catch (error) { add(judgeToggle({ kind: "equip", name: item.name, error: redact(error.message) })); }
    }

    // --- Magic: said, not done ---
    const spells = subject.items.filter((i) => i.type === "spell");
    if (spells.length) add(untested("magic", `Spellcasting (${spells.length} spell${spells.length === 1 ? "" : "s"})`, "Casting asks for targets, options and sometimes a template on a scene, and spends Power Points as part of a turn. It needs a person: cast from an imported copy on a test scene."));
    const usable = subject.items.filter((i) => ["feat", "ability"].includes(i.type) && !i.effects.size).length;
    if (usable) add(untested("other", `Feats and abilities used by hand (${usable})`, "A feat or ability with no Active Effect acts when someone uses it in play, often in answer to an event. That is not exercised here."));
    const runes = subject.items.filter((i) => String(i.system?.runes ?? "").trim()).length;
    if (runes) add(untested("effects", `Runes (${runes} item${runes === 1 ? "" : "s"})`, "A rune acts on a Strike that hits or on a use of the item. Only its effect on the statistics above, if any, was seen."));
    for (const [area, title, why] of NOT_ATTEMPTED) add(untested(area, title, why));
  } catch (error) {
    console.error(`${MODULE_ID} | automation run failed`, error);
    add(failed("other", "The test run itself", `The run stopped: ${redact(String(error?.message ?? error)).slice(0, 240)}`));
  } finally {
    onProgress("clean-up");
    Hooks.off("createChatMessage", hook);
    for (const level of ["warn", "error", "info"]) ui.notifications[level] = noteBefore[level];
    await game.settings.set("core", "messageMode", modeBefore).catch(() => {});
    await wait(500);
    const mine = new Set(created.actors.map((a) => a.id));
    const cards = created.messages.filter((m) => mine.has(m.speaker?.actor) || [...mine].some((id) => JSON.stringify(m.flags ?? {}).includes(id)) || String(m.content ?? "").includes("[sandbox")).map((m) => m.id).filter((id) => game.messages.has(id));
    if (cards.length) await ChatMessage.deleteDocuments(cards).catch(() => {});
    for (const actor of created.actors) await actor.delete({ trgSharedLibrarySync: true }).catch(() => {});
    if (created.folder) await created.folder.delete().catch(() => {});
  }
  const out = finish();
  const id = doc.flags?.[MODULE_ID]?.entry?.id ?? doc.flags?.[MODULE_ID]?.link?.id ?? null;
  if (id) { const all = { ...(getSetting("automationResults") ?? {}) }; all[id] = out.record; await setSetting("automationResults", all); }
  return out;
}

/** Anything a run left behind (a crash of the browser mid-run): the sandbox folder and its actors. */
export async function clearSandbox() {
  const folders = game.folders.filter((f) => f.type === "Actor" && f.name === SANDBOX_FOLDER); let n = 0;
  for (const folder of folders) { for (const actor of folder.contents) if (actor.flags?.[MODULE_ID]?.sandbox) { await actor.delete(); n += 1; } if (!folder.contents.length) await folder.delete(); }
  return n;
}
