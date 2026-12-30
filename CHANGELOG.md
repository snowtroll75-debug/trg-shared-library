# Changelog

## 0.11.0 (30 December 2026: Shared PCs)
- **New compendium: Shared PCs**, for player characters. A character sheet is filed there by default; the publishing window still offers NPCs, for an NPC built on a character sheet. NPCs, companions and familiars go to Shared NPCs as before.
- The compendium is made by itself the next time a Gamesmaster opens a world that is already set up.
- The Shared Library window counts PCs separately.
- **A character already shared under NPCs stays there until you move it:** Update Shared Entry, change the category to PCs, Publish. The other installations move their copy when they synchronise.
- Every Gamesmaster needs 0.11.0 to receive entries in Shared PCs. An older version ignores them and does no harm.

## 0.10.1 (30 December 2026: containers)
- **An item published from a sheet leaves behind which bag it was in** (TRG Prime 3.721.131 or later). It arrived loose either way; the entry no longer carries the note.

## 0.10.0 (29 December 2026: publish an item from a sheet)
- **Publish an item straight from an actor's sheet.** Right-click its row (TRG Prime 3.721.122 or later), or use the Shared Library button in the item's own title bar (any version). It need not be in the Items list or a compendium first.
- **What belongs to its carrier stays behind:** quantity, equipped, invested, stowed, wear, spent charge and uses, and what granted it. The preview lists what was reset. The item on the sheet is not changed, apart from the note of which entry it became.
- Update Shared Entry, Publish as Variant, Propose Update, Compare, Dependencies, Validate and History work on it too. Update Local Copy and Run Automation Tests are not offered on a carried item: import a copy for those.

## 0.9.0 (first release, 26 December 2026: for the two-installation acceptance test)
- The same module as 0.8.1, published so that it can be installed and updated from its manifest address. 1.0.0 is kept for when two Gamesmasters on separate installations have passed the acceptance test.

## 0.8.1 (regression pass, interface review and guides; not released)
- **Synchronisation is quicker on a large first download:** up to four entry files are on request from GitHub at once. Entries are still checked and stored one at a time, in order; one that cannot be fetched fails alone.
- **Fixed: the Shared Library window could stay on "Checking…"** when it had nothing to wait for (opened within a minute of the last check, or with GitHub refusing at once). It now draws what it has.
- **Fixed: the window did not refresh while Foundry was in a background tab.**
- **The connection label says Offline** after a synchronisation that could not reach GitHub, instead of Connected.
- **Buttons are readable:** plain buttons in this module's windows use TRG Prime's parchment style instead of Foundry's dark translucent default. The warning colour is darker (contrast 4.1 to 1 raised to 6 to 1).
- New: Administrator, Gamesmaster and Developer guides; the joining handout brought up to date; `docs/IMPLEMENTATION_AUDIT.md`; `tools/perf.mjs`.

## 0.8.0 (Stage 4, part 4: playtest feedback and sourcebook review; passed live on one installation, not released)
- **Playtest feedback** on any entry (from its preview, or Dashboard → Review and Feedback): notes, encounter performance, balance, mechanical issues, suggested improvements, automation problems, a recommended Effective Level and a recommendation. Any Contributor may record it. It is stored in its own file beside the entry, against the revision that was played; the entry and its revision number do not change. Its author may withdraw it; an Administrator marks it reviewed with a note. Nothing is deleted.
- **Review status** for each entry: Shared, Under Review, Playtesting, Approved, Sourcebook Candidate, Official (with Draft, Deprecated and Archived, which the library already had). Set by an Administrator, with a destination sourcebook and a dated history.
- **Sourcebook review** (Administrators): a checklist built from the entry as it stands: destination chosen; contributors' permission recorded; validation; automation tests; dependencies; contributor artwork; official documents with the same name; feedback. Each line is OK, To decide or Blocked. An entry cannot be set to Approved or beyond while a line is Blocked.
- **Export package and integration proposal**: two downloaded files, a JSON package (the document exactly as shared, its credits, review, feedback and artwork list) and a written proposal in Markdown with suggested integration steps.
- **Official content is never touched.** The module does not modify, commit to, publish or release any official repository, module or compendium. Both files say so; integration is done by hand under separate authorisation.
- The guard's rules cover the two new kinds of file (`feedback/`, `reviews/`); the copy in the data repository was updated.

## 0.7.0 (Stage 4, part 3: automation tests; passed live on one installation, not released)
- **Run Automation Tests** (right-click → Shared Library…, or from the preview) for a creature or an item. The window first says exactly what a run does; nothing happens until the Gamesmaster presses Run.
- **What a run does**, through the system's own workflows: makes each attack (up to eight); deals damage with defences ignored, then damage of each type the creature lists as an immunity, resistance or weakness; heals; applies and removes Prone and Sickened; switches each Active Effect off and on; unequips and equips armour and shields. Each result quotes what was seen: the attack card's d20 and total, hit points before and after with the system's own steps ("resistance halves -> 5"), the statistics that moved.
- **Sandbox**: two temporary copies in their own folder. The document under test, every other actor, the scene and any encounter are never written to. Roll cards go to the Gamesmaster only. Copies, folder and cards are removed at the end, even if the run fails.
- **Where the system asks a question** (a versatile weapon's damage type), the run presses the dialog's default button and reports the question and the answer.
- **Statuses**: Verified, Partially verified, Failed, Unsupported, Untested. "Verified" cannot be produced without an observation; a field being filled in never counts.
- **Never attempted, and listed as Untested with the reason in every report**: spellcasting, damage rolls, criticals and fumbles, saves, area targeting, reactions, damage reduction from armour, durations, runes beyond their effect on statistics, feats and abilities used by hand, and anything on a player's client.
- The last result for a shared entry is kept on this PC (verdict, counts, who, when, revision) for the review that comes with sourcebook promotion.

## 0.6.0 (Stage 4, part 2: search, filters and preview; passed live on one installation, not released)
- **Browse Library is now a search.** Free text (every word must be found, in name, description, tags, traits, author, source or recorded facts); filters for category, status (downloaded, not downloaded, variants, deprecated, archived), author, source, tag, required module and validation result; favourites only; updated between two dates; sort by name, last updated, published, level, author, category or version, either way; Clear filters.
- **Facts by kind**, under "More filters for…": creatures (Effective Level, Design Points, level, creature type, race, size, traits, immunities, resistances, weaknesses, casts spells, tradition, movement), items (item level, price, category, weapon group, damage type, traits, runes, slot, quality, material), spells (Power Point cost, Focus, tradition, category, availability, specialist, traits, defence or save, range, area, damage type, Action Point cost), feats and abilities (level, category, class, race, archetype, prerequisites, traits). Numbers filter by range; the rest by choice or text.
- **Only filters with data behind them are shown.** A filter appears when at least one entry has a value for it; a fact the system does not store (a creature's environment, an item's rarity, a feat's Action Point cost) is not offered at all.
- **Saved searches**, per user: save the current filters and sorting under a name, load it again, delete it.
- The facts are recorded in the library's index at publication, so entries can be found before they are downloaded. Entries published before 0.6.0 have none until their next update.
- **Preview**: the eye in any list opens a read-only view without importing: artwork, key facts, statistics as the system calculates them, attacks, abilities, feats, spells, equipment, Active Effects, a scene's contents, a macro's code, description as plain text. It has no fields to edit. From it: Import, Drag into World, Add to Favourites, Compare (when you have a copy), View Dependencies, View Validation, View History, Publish Variant, Propose Changes (someone else's entry), and the full sheet, which opens read-only. An entry not yet downloaded shows what the index knows and a Download button.

## 0.5.0 (Stage 4, part 1: mechanical validation and Codex integration; passed live on one installation, not released)
- **Validate Content** now opens a validation report: a verdict (Passed, Information, Unverified, Warning, Error, Critical) and every finding with where it is, the current value, the expected value and where that comes from, why it matters, a suggested correction, and a Retest button. Passed checks are counted and can be shown.
- **Where expected values come from.** Nothing is invented: Foundry's own validation and the system's list of document types; a blank prepared TRG Prime actor (Active Effect keys); the system's own calculation (statistics); statistics a sourcebook module recorded on a creature; and the Codex's own analysis for Design Points and Effective Level. What none of these can check is listed as "Not checked by any rules engine".
- **Codex**: for a creature, recorded Design Points and Effective Level are compared with the Codex's ledger for the creature as it stands. Components the Codex cannot value, an actor with no creature type, a Codex error and a missing Codex each give "Unverified", never a guess. Feats, abilities and spells are reviewed only when they carry a Codex design record. The library works without the Codex.
- **Checked in memory.** The document is built from a copy of its data; nothing is created in the world, rolled or changed.
- **Mark as intended**: a Gamesmaster can mark a Warning or Error as deliberate homebrew, with a reason. The mark stays visible, stops counting against the verdict, is published with the entry, and lapses if the values change. A Critical finding cannot be marked.
- **Gates**: Critical content cannot be published (whatever starts the publication) or brought into a world (the module's Import and a drag from the shared compendium alike). An unmarked Error asks for confirmation.
- The publish window shows the verdict; a published entry stores its verdict and marks (`validation`), and the index lists the verdict for searching later. Marking or unmarking a finding counts as a change to publish.
- `npm run lint`: finds a function that is called but no longer exists, which the Node tests cannot see in code that only runs inside Foundry (found one during this work).

## 0.4.0 (Scenes and Macros; passed live on one installation, not released)
- **Two new categories: Shared Scenes and Shared Macros.** Publish, update, variant, propose, history, archive, Update Local Copy and the dashboard work for them as for everything else. A world set up on an earlier version gets the two new compendia by itself at the next Gamesmaster login.
- **A scene is shared as a map and its fittings**: levels, backgrounds, walls and doors, lights, tiles, drawings, map notes, regions, grid, darkness and weather. Custom pictures (map, tiles, thumbnail) are uploaded once like any other artwork.
- **Not shared from a scene**: tokens; whether the scene is active or in the navigation bar; its playlist and journal; the journal a map note points at (the note keeps its text and place); regions tied to a token (auras); ambient sounds that use the Gamesmaster's own sound file; video backgrounds and tiles. The publish window lists each of these.
- **Nothing runs by itself.** A region behaviour that runs a script or a macro when a token moves is never published, and an entry that carries one is refused on arrival. 
- **A macro is shared exactly as written** (its code is not rewritten or cleaned), without the world user who made it. The publish window warns for a script macro and lists any world IDs the code names; a Gamesmaster who imports a script macro is told whose code it is and to read it first. The module never runs a macro.
- **Update Local Copy on a scene** compares only what the library carries, so tokens, aura regions, the Gamesmaster's own sounds and navigation settings are never removed or changed by it.
- The guard's rules know the two new folders (`scenes/`, `macros/`); the copy in the data repository was updated.
- Dashboard: Scenes and Macros cards.

## 0.3.0 (Stage 3: ownership, revisions and the dashboard; passed live on one installation, not released)
- **Roles**: Administrator, Editor, Contributor, Viewer, kept in the library itself (`contributors/`). The Gamesmaster who initialised the library is its administrator; anyone else is a Viewer until an administrator adds them. The module refuses what a role may not do.
- **Guard workflow** for the data repository (`data-repo-template/.github`): judges every push by the same rules file the module uses and undoes a push that breaks them, in a new commit, with a record. Not yet installed in the data repository.
- **Revisions are kept**: every update stores the revision it replaces. Version history shows what changed in each; any stored revision can be imported, compared with the current one, or restored as a new revision.
- **Conflicts**: a change based on an older revision is stopped before anything is uploaded and shown original / yours / library's side by side, with Keep Remote Version, Retain Local Changes, Merge Compatible Changes, individual choices, Publish as Variant and Submit Proposed Update. Embedded items, lists and pictures are never merged without a decision.
- **Local copies**: a document is shown as a Local Campaign Copy, a Locally Modified Copy, your published source or your variant. **Update Local Copy** previews the changes, writes a backup, keeps current hit points and other play state, and leaves unchanged items untouched.
- **Proposals**: Propose Update for someone else's entry; its owner or an editor approves (a new revision credited to the proposer) or rejects with a reason; the proposer may withdraw. Gamesmasters are told once about proposals waiting for them and decisions on their own.
- **Archive, restore, deprecate with a replacement, permanent deletion** (administrators, after typing the name). Entries that depend on one being removed are listed first. Campaign copies are never touched.
- **Dashboard**: one window with fourteen areas (Dashboard, Browse Library, My Contributions, Recent Additions, Favourites, Updates, Pending Publications, Proposals, Conflicts, Dependencies, History, Contributors, Diagnostics, Settings). It replaces the Stage 2 library window.
- Fixed in live testing: Update Local Copy wiped every flag on the document, the link included (a "replace" option was being reused by the system's own follow-up update); the author's own picture path was reported as a change; the dashboard showed the library as it was before this client's last publication.

## 0.2.0 (Stage 2: publishing and synchronisation; accepted in the Test world on one installation, not released)
- **Publish to Shared Library** from the right-click menu of actors, items, journals and roll tables (world documents and compendium entries), from sheet headers, and for whole folders in one go.
- Publishing window: category, author, version, level, Effective Level, Design Points, traits, source, tags, description, change notes; what to include (portrait, token, icons, embedded items, Active Effects, spells, abilities, linked documents, GM notes, dependency list); a preview of every file to be uploaded; warnings for missing dependencies, broken links, same-name entries and private details. Publish, Save Draft, Cancel.
- Update Shared Entry (a new revision by its owner), Publish as Variant (a separate entry linked to its parent), View Shared Version, Compare with Shared Version, Check Dependencies, Validate Content, View Version History, Disconnect from Shared Entry.
- Serialisation from the system's real data: embedded IDs, system data, automation flags and compendium sources kept exactly; ownership, folders, user IDs, GM notes, other modules' data and scripts left out. A creature can be published fully restored, using the live actor's calculated maximums.
- Artwork: custom pictures uploaded once under their SHA-256 checksum; Foundry, system and sourcebook art referenced, never copied; downloaded to `Data/trg-shared-library/assets`, checked, with placeholders for anything missing.
- Dependencies classified as installed, available in the library, missing, incompatible, optional or unresolved.
- Permanent shared IDs; world links between shared documents rewritten to UUIDs that are the same on every installation.
- Synchronisation: at GM login, on a timer, by hand, per category and per entry; incremental (one listing request shows what changed); every download validated before it is written; safe to interrupt and cancel; one job per world; history.
- Notification of new content with View Changes, Synchronise All and Later.
- Offline: shared compendia stay usable; publications are queued and re-checked against the library before they are sent.
- The library's own window: connection, changes, pending publications, shared compendia, history.
- Fixed in live testing: a caster was published with no power points (calculated maximums are stored as 0); the publishing window could open with an empty preview; Compare reported differences that were only key order; a GM who made a document was reported as a player owner; the directory menu was longer than the screen.

## 0.1.0 (Stage 1 complete and accepted in the Test world; not released)
- Module foundation for Foundry VTT 14 and TRG Prime 3.721.42 or later: settings, localisation, logging with credential masking, version checks, world-data migration, Gamesmaster-only start-up.
- Sign-in with a GitHub App's device flow through a relay that holds no secret; a pasted token as the fallback. Expiry, renewal, revocation and sign-out handled.
- GitHub client for one repository: conditional requests, rate-limit handling, bounded retries, and atomic multi-file commits that refuse to overwrite a branch that has moved.
- Setup wizard (ten steps) and connection test in plain English.
- 21 shared world compendia in one folder, locked and hidden from players; missing ones are created, nothing is duplicated.
- Sign-in relay (`relay/relay.php`).
- The shared library's public connection details are built in, so an additional Gamesmaster only signs in.
- Fixed in live testing: the Settings-tab button did not appear; a stale message stayed on the Sign-in step.
