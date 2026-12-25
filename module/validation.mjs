/**
 * Mechanical validation: turns facts gathered about a document (a "probe") into findings.
 *
 * This file knows no TRG Prime rules. Every expected value in a finding comes from somewhere that
 * does: the system's own data models and calculations, the Codex's own Design Point ledger, or the
 * statistics a sourcebook module recorded on the document. Where nothing authoritative can check a
 * thing, the finding says "Unverified"; nothing here guesses, and nothing here changes a document.
 *
 * The probe is gathered in Foundry by validate-live.mjs. Keeping the judgement here, free of Foundry,
 * is what lets it be tested.
 */

export const SEVERITY = Object.freeze({ passed: "passed", information: "information", warning: "warning", error: "error", critical: "critical", unverified: "unverified" });
/** Worst last. "Unverified" ranks above "Information": a check that could not be made matters more than a remark. */
export const SEVERITY_ORDER = Object.freeze(["passed", "information", "unverified", "warning", "error", "critical"]);
export const AREAS = Object.freeze(["structure", "automation", "references", "statistics", "codex", "publication"]);
const rank = (s) => SEVERITY_ORDER.indexOf(s);
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 0.05;
const show = (v) => (v === null || v === undefined || v === "" ? "–" : typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v));

/** A stable ID, so an acknowledgement made for a finding still matches it at the next test, and stops matching when the values change. */
export function findingId(area, check, location = "", current = "", expected = "") {
  const text = [area, check, location, show(current), show(expected)].join("|");
  let h = 2166136261; for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${area}.${check}.${(h >>> 0).toString(36)}`;
}

function make(area, check, severity, f) {
  // "standing": true for a remark that is the same for every document of its kind (what no engine checks). It is shown and counted but never decides the verdict.
  return { standing: Boolean(f.standing), id: findingId(area, check, f.location, f.current, f.expected), area, check, severity, title: f.title, location: f.location ?? "", current: f.current ?? null, expected: f.expected ?? null, explanation: f.explanation ?? "", suggestion: f.suggestion ?? "", reference: f.reference ?? "" };
}

/**
 * @param {object} probe  see validate-live.mjs `gather`
 * @returns {object[]} findings, in the order found
 */
export function judge(probe) {
  const out = []; const add = (area, check, severity, f) => out.push(make(area, check, severity, f));
  const sys = `Foundry document schema; document types of TRG Prime ${probe.system?.version ?? "?"}`;

  // --- Structure: can the system open it at all? ---
  if (!probe.typeKnown) add("structure", "type", "critical", { title: `The system has no ${probe.documentType} of type "${probe.type}"`, location: "type", current: probe.type, expected: (probe.knownTypes ?? []).join(", "), explanation: "The installed system and modules do not define this kind of document, so it cannot be opened or used.", suggestion: "Install or enable the module that provides this type, or do not use this entry.", reference: sys });
  if (probe.construct && !probe.construct.ok) add("structure", "construct", "critical", { title: "The system cannot open this document", location: probe.construct.where ?? "(document)", current: probe.construct.error, explanation: "Building the document in memory failed. It must not be imported or used as it is.", suggestion: "Open the original, correct the field named in the message and publish it again.", reference: sys });
  for (const m of probe.models ?? []) {
    if (!m.known) add("structure", "embeddedType", "error", { title: `"${m.name}" is of a type the system does not have`, location: m.where, current: m.type, explanation: "An embedded item of an unknown type will be dropped or will break the sheet.", suggestion: "Enable the module that provides it, or remove the item.", reference: sys });
    else for (const f of m.failures ?? []) add("structure", "model", "error", { title: `"${m.name}" is not accepted by Foundry`, location: `${m.where}${f.path ? ` → ${f.path}` : ""}`, current: f.message, explanation: "Foundry's own validation rejects this value, so the item cannot be created.", suggestion: "Correct the value on the original item.", reference: sys });
  }
  if (probe.typeKnown && probe.construct?.ok && !(probe.models ?? []).some((m) => !m.known || m.failures?.length)) {
    add("structure", "model", "passed", { title: "Foundry accepts the document and the system knows its type", location: `${1 + (probe.models ?? []).length} document(s) checked`, reference: sys });
  }

  if (probe.partial?.length) add("statistics", "partial", "unverified", { title: "Statistics, Design Points and Effective Level were not compared", location: probe.partial.join(", "), explanation: "An item on the document could not be read (see Structure), so anything calculated without it would be misleading. Correct the item and retest." });

  // --- Automation: do Active Effects point at values the system has? ---
  const effects = probe.effects ?? []; const badEffects = effects.filter((e) => e.exists === false);
  for (const e of badEffects) add("automation", "effectKey", "warning", { title: `Active Effect "${e.effect}" changes a value the system does not have`, location: e.where, current: e.key, explanation: "No such group of values exists on a TRG Prime actor, so the change will do nothing. The usual cause is a mistyped key.", suggestion: "Check the key against the same effect on official content.", reference: "A blank prepared TRG Prime actor" });
  const checkedEffects = effects.filter((e) => e.exists === true).length;
  if (checkedEffects && !badEffects.length) add("automation", "effectKey", "passed", { title: "Active Effect keys name values the system has", location: `${checkedEffects} change(s) checked`, explanation: "Checked as far as the group each key belongs to; a wrong last word cannot be detected.", reference: "A blank prepared TRG Prime actor" });
  const skipped = effects.filter((e) => e.exists === null).length;
  if (skipped) add("automation", "effectKeyOther", "unverified", { standing: true, title: `${skipped} Active Effect change(s) target flags or other non-system data`, location: "Active Effects", explanation: "Only keys under system data can be checked against a prepared actor." });
  if (probe.macro) add("automation", "macro", probe.macro.type === "script" ? "unverified" : "information", { standing: true, title: probe.macro.type === "script" ? `Script macro, ${probe.macro.lines} line(s): the code is not analysed` : "Chat macro", location: "command", explanation: probe.macro.type === "script" ? "The library never runs a macro and does not judge its code. Read it before running it." : "" });

  // --- References ---
  for (const r of probe.references ?? []) {
    if (r.resolved) continue;
    if (r.provenance) add("references", "source", "information", { title: "Its compendium source is not on this PC", location: r.where, current: r.ref, explanation: "This only records where the document was copied from. Nothing depends on it at the table." });
    else add("references", "link", "warning", { title: "A linked document cannot be found on this PC", location: r.where, current: r.ref, explanation: "A link, granted item or automation reference points at a compendium entry that is not installed here.", suggestion: "Enable the module it comes from, or synchronise the Shared Library." });
  }
  const resolved = (probe.references ?? []).filter((r) => r.resolved).length;
  if (resolved && !(probe.references ?? []).some((r) => !r.resolved && !r.provenance)) add("references", "link", "passed", { title: "Linked documents are all present", location: `${resolved} reference(s) checked` });
  for (const d of probe.requires ?? []) {
    if (d.status === "missing") add("references", "module", "error", { title: `Needs ${d.label}, which is not installed or not active`, location: "requires", current: d.note ?? "not available", expected: d.label, explanation: "Content from this module is used by the document; without it parts will be missing or will not work.", suggestion: `Install and enable ${d.label}.` });
    else if (d.status === "incompatible") add("references", "system", "critical", { title: `Made for a different game system (${d.label})`, location: "requires", current: d.note ?? "", explanation: "It cannot be used in a TRG Prime world." });
    else if (d.status === "unresolved") add("references", "version", "warning", { title: `${d.label}: this PC has an older version than the one it was published with`, location: "requires", current: d.note ?? "", explanation: "Newer rules or content may be missing here.", suggestion: `Update to ${d.label} or later.` });
  }

  // --- Statistics the system calculates ---
  for (const b of probe.broken ?? []) add("statistics", "calculated", "error", { title: `The system could not calculate ${b.label}`, location: b.path, current: show(b.value), expected: "a number", explanation: "A calculated statistic is missing or not a number, which usually means a malformed attribute, class or item on the document.", reference: "TRG Prime actor preparation" });
  if (probe.calculated?.length && !(probe.broken ?? []).length) add("statistics", "calculated", "information", { title: "Statistics as the system calculates them", location: "prepared actor", current: probe.calculated.map((c) => `${c.label} ${show(c.value)}`).join(", "), explanation: "These are the values in play. They are calculated from the document's race, class, items and effects, not stored.", reference: "TRG Prime actor preparation" });
  for (const p of probe.published ?? []) {
    const same = close(p.stored, p.calculated);
    add("statistics", `published.${p.key}`, same ? "passed" : "warning", { title: `${p.label}: recorded ${show(p.stored)}, calculated ${show(p.calculated)}`, location: p.path, current: p.calculated, expected: p.stored, explanation: same ? "" : "The statistic recorded on the document from its sourcebook differs from what the system calculates for it.", suggestion: same ? "" : "If the change is intended (a variant), acknowledge it; otherwise correct the document.", reference: p.reference ?? "Statistics recorded on the document" });
  }

  // --- Codex ---
  const cx = probe.codex;
  if (cx) {
    const ref = cx.source || `TRG Prime Codex module ${cx.version ?? ""}`.trim();
    if (!cx.applies) { /* no Codex rule concerns this kind of document: say nothing */ }
    else if (!cx.available) add("codex", "available", "unverified", { title: "Design Points and Effective Level were not checked", location: "Codex", explanation: "The TRG Prime Codex module is not installed or not active on this PC. Everything else was still checked." });
    else if (cx.error) add("codex", "error", "unverified", { title: "The Codex could not value this document", location: "Codex", current: cx.error, explanation: "The Codex's own calculation stopped with this message. No value is assumed.", reference: ref });
    else if (cx.noType) add("codex", "noType", "unverified", { standing: true, title: "No Design Points or Effective Level: the actor has no creature type", location: "Codex", explanation: "The Codex values a creature from its creature type item. An actor without one (a vehicle, a hazard, or a creature whose type was never added) has no ledger.", suggestion: "If this is a creature, add its creature type.", reference: ref });
    else if (cx.kind === "creature") {
      for (const p of cx.problems ?? []) add("codex", "problem", "warning", { title: "The Codex reports a problem with this creature", location: "Codex analysis", current: p, reference: ref });
      const unresolved = cx.unresolved ?? [];
      if (unresolved.length) add("codex", "unresolved", "unverified", { title: `${unresolved.length} component(s) have no Codex value`, location: "Design Point ledger", current: unresolved.slice(0, 12).join("; "), explanation: "The Codex has no published or approved cost for these, so the total below is incomplete. Nothing is estimated here.", suggestion: "Value them in the Codex's creature construction window.", reference: ref });
      if (cx.calculatedDP == null) add("codex", "dp", "unverified", { title: "The Codex gave no Design Point total", location: "Design Point ledger", reference: ref });
      else if (!Number(cx.storedDP)) add("codex", "dp", "information", { title: `No Design Points are recorded; the Codex calculates ${show(cx.calculatedDP)}${unresolved.length ? " so far" : ""}`, location: "Design Points", current: "not recorded", expected: cx.calculatedDP, reference: ref });
      else if (close(cx.storedDP, cx.calculatedDP) && !unresolved.length) add("codex", "dp", "passed", { title: `Design Points: recorded ${show(cx.storedDP)}, calculated ${show(cx.calculatedDP)}`, location: "Design Points", current: cx.storedDP, expected: cx.calculatedDP, reference: ref });
      else add("codex", "dp", unresolved.length ? "unverified" : "warning", { title: `Design Points: recorded ${show(cx.storedDP)}, calculated ${show(cx.calculatedDP)}`, location: "Design Points", current: cx.storedDP, expected: cx.calculatedDP, explanation: unresolved.length ? "The calculated total is incomplete (see the unvalued components), so the two cannot be compared reliably." : "The recorded total differs from the Codex's ledger for the creature as it now stands.", suggestion: unresolved.length ? "" : "Re-value the creature in the Codex, or acknowledge the difference if it is intended.", reference: ref });
      if (cx.calculatedEL != null && Number.isFinite(Number(cx.storedEL)) && cx.storedEL !== null && cx.storedEL !== "") {
        const same = Number(cx.storedEL) === Number(cx.calculatedEL);
        add("codex", "el", same && !unresolved.length ? "passed" : unresolved.length ? "unverified" : "warning", { title: `Effective Level: recorded ${show(cx.storedEL)}, calculated ${show(cx.calculatedEL)}`, location: "Effective Level", current: cx.storedEL, expected: cx.calculatedEL, explanation: same || unresolved.length ? "" : "The recorded Effective Level differs from the one the Codex derives from the Design Point total.", suggestion: same || unresolved.length ? "" : "Re-value the creature in the Codex, or acknowledge the difference if it is intended.", reference: ref });
      } else if (cx.calculatedEL != null) add("codex", "el", "information", { title: `No Effective Level is recorded; the Codex calculates ${show(cx.calculatedEL)}`, location: "Effective Level", expected: cx.calculatedEL, reference: ref });
      if (cx.provisional) add("codex", "provisional", "information", { title: "The Codex valued this from the creature's items, not from a recorded design", location: "Codex analysis", explanation: "Its ledger was rebuilt by reading the creature. A creature built in the Codex carries its design and is valued exactly.", reference: ref });
      for (const u of (cx.unmatched ?? []).slice(0, 12)) add("codex", "unmatched", "information", { title: "The Codex did not recognise a component", location: "Codex analysis", current: u, reference: ref });
    } else if (cx.kind === "design") {
      if (!cx.recorded) add("codex", "design", "unverified", { standing: true, title: "Its Design Point cost was not checked", location: "Codex", explanation: "The item carries no Codex design record. The Codex cannot derive a cost from the finished item alone, and nothing is estimated here.", suggestion: "Design it in the Codex's design window to record its cost.", reference: ref });
      else {
        for (const p of cx.problems ?? []) add("codex", "designProblem", "warning", { title: "The Codex's design review reports a problem", location: "Codex design record", current: p, reference: ref });
        for (const g of cx.gaps ?? []) add("codex", "designGap", "information", { title: "The Codex's design review notes an open point", location: "Codex design record", current: g, reference: ref });
        if (!(cx.problems ?? []).length) add("codex", "design", "passed", { title: "The Codex's design review reports no problem", location: "Codex design record", current: cx.total != null ? `${show(cx.total)} DP` : null, reference: ref });
      }
    }
  }

  // --- Publication (only when the document was dry-built for publishing) ---
  for (const p of probe.publication ?? []) add("publication", p.check, p.severity, p);

  // --- What nothing here can check: said once, plainly ---
  if (probe.notChecked?.length) add("statistics", "notChecked", "unverified", { standing: true, title: "Not checked by any rules engine", location: probe.notCheckedWhere ?? "", current: probe.notChecked.join(", "), explanation: "Neither the system nor the Codex exposes a check for these, so they were not judged. A field being present does not make it correct." });
  return out;
}

/**
 * @param {object[]} findings
 * @param {object[]} acknowledged  [{id, by, at, note}] — intentional homebrew deviations accepted by a Gamesmaster
 */
export function summarise(findings, acknowledged = []) {
  const acks = new Map((acknowledged ?? []).map((a) => [a.id, a]));
  const counts = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0])); let worst = "passed"; let open = 0;
  const rows = findings.map((f) => {
    // A Critical finding can never be acknowledged away; neither can "Unverified" (there is nothing to accept) or a pass.
    const ack = canAcknowledge(f) ? acks.get(f.id) ?? null : null;
    counts[f.severity] += 1;
    // The standing list of things no engine checks is shown and counted, but does not decide the verdict: it is the same for every document of a kind.
    if (!ack && !f.standing && rank(f.severity) > rank(worst)) worst = f.severity;
    if (!ack && (f.severity === "warning" || f.severity === "error")) open += 1;
    return { ...f, acknowledged: ack };
  });
  return { status: worst, counts, open, acknowledged: rows.filter((r) => r.acknowledged).length, usable: counts.critical === 0, findings: rows };
}

export const canAcknowledge = (f) => f.severity === "warning" || f.severity === "error";

/** What is stored with a published entry: the verdict and who accepted what, not the whole report (anyone can retest). */
export function record(summary, { by, at, system, codex }) {
  return {
    status: summary.status, counts: summary.counts, at, by, system: system ?? null, codex: codex ?? null,
    acknowledged: summary.findings.filter((f) => f.acknowledged).map((f) => ({ id: f.id, title: f.title, severity: f.severity, by: f.acknowledged.by, at: f.acknowledged.at, note: f.acknowledged.note ?? "" }))
  };
}

/** May this be imported or published? Critical never; an unacknowledged Error only after an explicit yes. */
export function gate(summary) {
  if (!summary.usable) return { allow: false, confirm: false, reason: "critical" };
  const errors = summary.findings.filter((f) => f.severity === "error" && !f.acknowledged).length;
  return errors ? { allow: true, confirm: true, reason: "error", errors } : { allow: true, confirm: false, reason: null };
}

/** The brief's checklist for each kind, less what a probe actually covered. Used to say honestly what was not judged. */
export const CHECKLIST = Object.freeze({
  creature: ["racial modifiers", "class progression", "skills and proficiencies", "damage reduction, resistances, immunities and weaknesses", "movement and reach", "natural attacks", "casting, Focus and Power Points", "feat prerequisites", "equipment legality"],
  item: ["level and price", "weight", "damage and damage type", "fumble", "weapon group", "armour statistics", "traits", "runes", "activation, investment, usage and charges", "crafting information"],
  spell: ["Power Point and Focus cost", "casting requirements and time", "Action Point cost", "range, area, duration and targets", "saves", "damage formulas", "traits, schools and traditions", "specialist requirements", "warping options"],
  feat: ["prerequisites", "level and progression", "archetype, class and racial restrictions", "traits", "action cost and frequency", "resources", "granted abilities"]
});
