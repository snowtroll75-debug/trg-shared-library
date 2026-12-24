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
