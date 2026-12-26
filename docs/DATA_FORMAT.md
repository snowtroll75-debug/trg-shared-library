# Data format (schema version 1)

## An entry: `<category folder>/<shared ID>.json`

| Field | Meaning |
|---|---|
| `format`, `schemaVersion` | `trg-shared-entry`, `1`. An entry with a higher version is refused with "update the module". |
| `id` | Permanent shared ID: 16 characters, drawn at first publication, never a world ID. It is also the entry's ID in the shared compendium, so its UUID is the same on every installation: `Compendium.world.shared-<pack>.<Type>.<id>`. |
| `documentType`, `type`, `pack`, `name` | What it is and which shared compendium it is filed under. `pack` must match the folder. |
| `meta` | description, category, level, effectiveLevel, designPoints, traits, source, tags, visibility, status. |
| `author`, `owner`, `origin` | Who first published it, who may update it, the original document ID and repository. |
| `parent` | For a variant: the entry it was made from (`id`, `revision`, `version`). |
| `version`, `revision`, `revisions[]`, `updated`, `updatedBy` | Semantic version, a counter, and one line per revision (version, date, by, notes, checksum). |
| `system`, `requires[]` | TRG Prime version published with; modules needed (`optional: true` when only the origin of embedded copies). |
| `dependencies[]` | `compendium` (UUID), `shared` (shared ID), `asset` (checksum), `world` (an unresolved link into the author's world). |
| `assets[]` | Custom artwork: `sha256`, `ext`, `path`, `role`, `bytes`. |
| `checksum` | SHA-256 of the canonical JSON (sorted keys) of `document`. |
| `document` | The document's stored data, sanitised (see below). Images that were uploaded appear as `@shared-asset/<sha256>.<ext>`. |

## What the serialiser does (`module/serialise.mjs`)

- Keeps: `system`, embedded items and effects **with their `_id`s**, `flags.trg-prime`, flags of TRG modules, `_stats.compendiumSource`, the prototype token.
- Removes: `_id` (kept as `origin.documentId`), `ownership`, `folder`, `sort`, `_stats.lastModifiedBy` and times, flags of other modules, script tags and inline event handlers.
- Blank unless "GM notes" is ticked: `system.gm.notes`, `gm.treasure`, `gm.faction`, `gm.role`, `details.notes`.
- "Fully restored": HP, PP, AP, reactions and conviction set to the **live actor's calculated maximum** (several are stored as 0 and derived); temporary HP and locked PP to 0; effects with a duration or a status removed; weapon turn state, spell `prepared`/`sustained`, affliction stage and `usesValue` reset. Stored maximums are never changed.
- World links (`Actor.<id>` and so on): rewritten to the shared UUID when the target is shared or published in the same commit; otherwise left and listed as an unresolved `world` dependency.

## Validation before use (`validateEntry`)

Format and schema version; shared ID shape; file name matches ID and category; document type and sub-type allowed for the category; name; revision history length; system; lists present; artwork names; no `ownership` or `folder`; size; checksum. Anything else in the repository is ignored. Nothing downloaded is executed.

## On the receiving PC

- The entry becomes a document in the locked world compendium `world.shared-<pack>` with `_id` = shared ID and `flags.trg-shared-library.entry` (ID, path, blob hash, revision, version, checksum, author, revisions, requirements).
- Artwork is written to `Data/trg-shared-library/assets/<sha256>.<ext>` after its checksum and file signature are checked; a picture that cannot be had becomes a placeholder and the entry is retried at the next sync.
- A document created from a shared entry gets `flags.trg-shared-library.link` (`role: "copy"`) and is otherwise independent. A published document gets `role: "source"`, a published variant `role: "variant"`.

## World settings used for state

`jobLock` (which Gamesmaster client is synchronising), `publishQueue` (requests waiting for a connection: document UUID, mode, options; never content), `syncHistory` (last 25 jobs). None holds credentials.

## Added in 0.3.0

| Path | Holds |
|---|---|
| `contributors/<login>.json` | `{ login, name, role, active, added, addedBy, updated, updatedBy }`. Roles: `viewer`, `contributor`, `editor`, `administrator`. |
| `manifest.json` → `administrators` | Logins that are administrators whatever their contributor record says. Absent: the account in `created.by`. |
| `archive/revisions/<id>/<n>.json` | The entry file exactly as it stood at revision `n`, written by the update that replaced it. |
| `archive/entries/<id>.json` | An archived entry, whole, plus `archived: { by, date, reason, replacement }`. |
| `archive/guard/<time>.json` | The guard's record of a push it undid. |
| `proposals/<entry id>/<proposal id>.json` | `{ format: "trg-shared-proposal", id, entry, name, baseRevision, by, byName, date, notes, status, changes, proposed, decidedBy, decidedAt, reason }`. `proposed` is a complete entry. `status`: `pending`, `approved`, `rejected`, `withdrawn`. |

Entry additions: `created`; `meta.status` may be `deprecated`, with `meta.replacement` (a shared ID); each `revisions[]` row may carry `changes` (`fields`, `added`, `removed`, `top`) and `approvedBy`.

Index rows add `owner`, `authorName`, `created`, `updatedBy`, `effectiveLevel`, `traits`, `description`, `source`, `status` (`archived` for an archived entry, whose `path` then points into the archive), `replacement`.

The rules for who may change what are `module/roles.mjs` (`can` for the module, `judgePush` for the guard).

## Added in 0.4.0: scenes and macros
- Folders `scenes/` and `macros/`, compendia `world.shared-scenes` and `world.shared-macros`. `documentType` is `Scene` or `Macro`; a macro's `type` is `script` or `chat`, a scene's is `Scene`. Schema version is still 1: a module older than 0.4.0 ignores both folders.
- **Scene document**: no `tokens`, `active`, `navigation`, `navOrder`, `playlist`, `playlistSound`, `journal`, `journalEntryPage`, `fog.reset`; no `author` or `ownership` on embedded documents; map notes have `entryId` and `pageId` null; regions with `attachment.token` or `flags.trg-prime.auraRegion` are left out; behaviours of type `executeScript` or `executeMacro` are left out; ambient sounds are kept only when their file is Foundry's, the system's, a module's or a web address (the module is then listed in `requires`); a video `src` is null. `thumb` is an image field like `img` and `src`.
- **Macro document**: no `author`. `command` is stored byte for byte; world IDs in it are reported in `dependencies` (kind `world`), never rewritten.
- **`validateEntry` refuses** a scene with tokens, with any of the world-state fields set, or with an `executeScript` / `executeMacro` behaviour (`data.scene`); a macro whose type is not `script` or `chat`, differs from the listing, has no `command` (`data.document`), or carries `author` (`data.private`).
- `contents` gains `levels, walls, lights, tiles, drawings, notes, sounds, regions, lines`. `meta.level` is null for both.
- Update Local Copy (`apply-plan.mjs`): scenes, macros and a scene's embedded documents are patched generically (every field the entry carries). A scene's present state is first reduced to what would be shared, so anything the library never carries is outside the comparison.

## Added in 0.5.0: validation
- An entry may carry `validation`: `{ status, counts, at, by, system, codex, acknowledged: [{ id, title, severity, by, at, note }] }`. It is the publisher's verdict at publication, not the report: any Gamesmaster can retest. `status` is one of `passed, information, unverified, warning, error, critical` (never `critical` in practice: such an entry is not published). The index row carries `validation` (the status). Entries published before 0.5.0 have none.
- `validation` is outside the checksum (which covers `document` only). A change to the set of acknowledged finding IDs makes an otherwise identical publication a new revision.
- A finding's `id` is `<area>.<check>.<hash of area, check, location, current, expected>`: stable between tests, different when the values differ.
- World documents keep their own marks in `flags.trg-shared-library.validation.acknowledged`; marks made on this PC for a shared entry are in the world setting `validationAcks`. Neither is ever part of a published document.
- Code: `module/validation.mjs` (pure: probe → findings → verdict, gates), `module/validate-live.mjs` (gathers the probe from Foundry, the system and the Codex), `module/validation-window.mjs`.

## Added in 0.6.0: facts for searching
- The index row carries `facets`: `{ kind: "creature" | "item" | "spell" | "feat", ...facts }`, or null for other kinds. Facts are read by `module/facets.mjs` from the published document; a fact is present only when the document has a value. They are not stored in the entry file (they are derived from `document`).
- Sources of each fact: creature `system.gm.challenge`, `system.gm.dp`, `system.identity.{level,race,size}`, `system.details.traits`, `system.combat.{immunities,resistances,weaknesses,movement}`, `system.magic.tradition`, creature-type and spell items; item `system.{itemLevel,price,category,group,damageType,traits,runes,slot,quality,material}`; spell `system.{ppCost,components.focus,tradition,category,availability,specialist,specialistClass,traits,defence,range,area,damage.type,castAP}`; feat and ability `system.{level,category,sourceClass,sourceRace,sourceArchetype,prerequisites,traits}`.
- Saved searches are in the client setting `savedSearches` (`[{ name, query }]`); they never leave the PC.
- Code: `module/facets.mjs`, `module/search.mjs` (both pure), `module/preview-window.mjs`.

## Added in 0.8.0: feedback and review records
- `feedback/<entry id>/<feedback id>.json`: `{ format: "trg-shared-feedback", id, entry, name, revision, version, by, byName, at, status: open | reviewed | withdrawn, notes, encounter, balance, issues, suggestions, automation, recommendedEL, recommendation: none | approve | changes | reject, reviewedBy?, reviewedAt?, reviewNote?, withdrawnAt? }`. `revision` is the entry's revision when it was written and never changes.
- `reviews/<entry id>.json`: `{ format: "trg-shared-review", entry, name, stage, destination, permissions: { confirmed, note }, updated, updatedBy, history: [{ stage, destination, revision, by, at, note }], packages: [{ at, by, revision, version }] }`. `stage` is one of `shared, underReview, playtesting, approved, candidate, official`.
- Neither is part of an entry, the index or a checksum. A module older than 0.8.0 ignores both folders.
- Guard rules (`roles.mjs`): feedback is added as `open` under the pusher's own account by a Contributor or above; changed or withdrawn only by its author; marked reviewed, changed once reviewed, or deleted only by an Administrator; its author and revision never change. Review files are an Administrator's.
- Export package: `format: "trg-shared-export"`; see `module/promotion.mjs` `exportPackage`.

