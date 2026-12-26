# Development progress

Brief: `TRG_Prime_Shared_Library_Claude_Prompt.docx`. Assessment: project doc `claude/shared-library-initial-assessment.md`.

## Decisions (Graham, 24 December 2026)
- Authentication: GitHub App device sign-in through a secret-less relay (PHP, trarisgames.co.uk); pasted token as fallback.
- Roles: detect-and-revert guard workflow in the data repository is acceptable.
- Development builds may be installed in the Test world only.
- Repositories: `snowtroll75-debug/trg-shared-library` (public) and `trg-shared-library-data` (private). Graham must create them: this session type cannot.

## Preliminary investigation — done
## Stage 1 — foundation
- [x] 6 Module: manifest, entry, settings, localisation, logging, version checks, migration, GM checks
- [x] 7 Authentication: device flow via relay, pasted-token fallback, expiry, renewal, revocation, sign-out; relay written
- [x] 7 GitHub client: conditional requests, rate limits, atomic commits
- [x] 8 Setup wizard (ten steps)
- [x] 9 Shared compendia: 21 world packs, folder, locked, GM-only (code)
- [x] 10 Settings with the brief's defaults and scopes
- [x] Automated tests 33/33, mutation 16/16, relay refusal paths
- [x] **Stage 1 acceptance in Foundry (Test world) — passed 24 Dec 2026** (see TEST_RESULTS.md)
- [x] Live device sign-in and real-repository connection test — passed
- [x] Public connection details built in (Graham's request)
- [x] Pushed to GitHub as branch `stage1-foundation` (not `main`: a push to `main` publishes a release)
- [ ] 9 Drag-and-drop from shared packs, identifier preservation, cache rebuild — with Stage 2 import
## Stage 2 — publishing and synchronisation (brief sections 11 to 18): built; accepted on ONE installation 24 Dec 2026
- [x] 11 Context menus: directory and compendium entries, sheet header, folders (bulk). Directory menu shows the starting actions plus "Shared Library…" (full list), because Foundry clips a long menu.
- [x] 12 Publishing window with preview, warnings, Publish / Save Draft / Cancel
- [x] 13 Serialisation (`module/serialise.mjs`), restored state from live maximums, privacy
- [x] 14 Artwork (`module/assets.mjs`): checksum store, dedupe, referenced sourcebook art, placeholders, local store outside the module folder
- [x] 15 Dependencies (`module/dependencies.mjs`): six classes, circular-safe
- [x] 16 Shared IDs and reference remapping; pack entry `_id` = shared ID
- [x] 17 Sync engine (`module/sync.mjs`): login, timer, manual, category, entry, incremental; lock; cancel; history; notification
- [x] 18 Offline: queue of requests, revalidated before upload
- [x] Automated 73/73; mutation 44/44; live pass in the Test world (see TEST_RESULTS.md)
- [x] 9 (carried from Stage 1) Import from shared packs keeps embedded IDs and stamps an independent copy
- [ ] **Stage 2 acceptance proper needs two installations.** Run so far with one PC and one GitHub account standing in for both GMs. Needs Graham's friend (GitHub username, collaborator invitation, the module installed).
- [ ] Not exercised live: two real GM clients contending for the lock; scheduled (timer) sync firing; a journal, a roll table and a bulk folder publication; token renewal after 8 hours.
- [ ] Publishing-window visibility field is fixed at "everyone with access" until roles exist (Stage 3).
- [ ] `index.json` is maintained by the publishing client inside the same atomic commit (the assessment proposed a workflow; the App cannot write workflow files, and the atomic commit already prevents two GMs fighting over it).

## Stage 3 — ownership, revisions, dashboard (brief sections 19 to 25): built; passed live on ONE installation 24 Dec 2026
- [x] 19 Roles in `contributors/` + manifest administrators; `module/roles.mjs` is the single rules file, copied byte-for-byte into the data repository for the guard
- [x] 19 Guard workflow and script written and tested on a real git repository. **Installed in the data repository 25 Dec 2026** (commit `173bf8b`, with Graham's go-ahead) and proven there: the installing push was accepted (run: success); a deliberate rule-breaking push (`301ee63`, an update that jumped from revision 4 to 9 and kept no snapshot) was undone by the guard in `f1661ae`, with its record in `archive/guard/`. Every Gamesmaster must now be on 0.3.0 or later
- [x] 20 Revisions kept in `archive/revisions/<id>/<n>.json`; change summary per revision; import / compare / restore
- [x] 21 Copy states; Update Local Copy with preview, backup and play state kept (`module/apply-plan.mjs`, `module/local.mjs`)
- [x] 22 Conflict detection before commit; three-way window (`module/diff.mjs`, `module/merge-window.mjs`)
- [x] 23 Proposals in `proposals/<entry>/<id>.json`; notifications
- [x] 24 Archive (`archive/entries/`), restore, deprecate, dependents warning, permanent deletion
- [x] 25 Dashboard, fourteen areas (`module/dashboard.mjs`)
- [x] Automated 92/92; mutation 66/66; live pass in the Test world (TEST_RESULTS.md)
- [ ] **Denied attempts by a lesser role have not been made live**: one account, an administrator, was available. The guard has refused a real push live (an administrator breaking the revision rule); refusals by role are covered by automated tests and by replaying the real repository's history through the guard as other roles. Lewi-88 (Graham's friend) is to be added as Contributor; until he signs in this stays open.
- [ ] Not exercised live: proposal reject and withdraw; approving as a different person from the proposer; Keep Remote Version; Retain Local Changes; the archive / deprecate / delete / contributor dialogs (their operations were run directly); a structural conflict (an item added on one side).
- [ ] Revisions published before 0.3.0 (the test entry's revisions 1 and 2) have no stored copy and cannot be restored.

## Scenes and Macros (asked for by Graham 25 Dec 2026, outside the brief's stages): built as 0.4.0; passed live on ONE installation
- [x] Categories `scenes` and `macros`; compendia added by themselves in a world set up earlier
- [x] Scene serialiser (no tokens, no world state, no self-running region behaviour); macro serialiser (code untouched, no world user)
- [x] Validation on arrival refuses what the serialiser would have removed
- [x] Update Local Copy for scenes and macros; comparison; dashboard cards; menus on the Scenes and Macros directories
- [x] Guard rules know both folders; copy in the data repository updated (commit `88e654e`, guard run: success)
- [x] Automated 100/100; mutation result in TEST_RESULTS.md; live pass in the Test world
- [ ] Not tried live: see K39. Graham has not said whether tokens should travel with a scene (K33).

## Stage 4 — in parts. Part 1 (brief 26 to 28: validation engine, Codex integration, results) built as 0.5.0; passed live on ONE installation 25 Dec 2026
- [x] 26 Validation engine: structure, Active Effect keys, links and requirements, system-calculated statistics, recorded statistics; runs in memory; changes nothing
- [x] 27 Codex: Design Points and Effective Level, stored against calculated, through `api.templates.analyseSource`; design review for items with a Codex design record; works without the Codex
- [x] 28 Results: six severities, summary, finding detail (location, current, expected, why, correction, reference), Retest, mark as intended, gates on publish and import
- [ ] 26, in the brief but not possible honestly: the long lists of fields to "check" for creatures, items, spells and feats have no rules engine behind them (K40, K42, K43). They are listed in every report as not checked.
- [x] Part 2 (29 search and filters, 30 preview): built as 0.6.0; passed live on ONE installation 25 Dec 2026. Not offered: filters with no field behind them (K47)
- [x] Part 3 (31 automation verification): built as 0.7.0; passed live on ONE installation 26 Dec 2026. Covers attacks, damage and defences, healing, two conditions, Active Effects, equipment. Not attempted and reported Untested: K51, K52
- [x] Part 4 (32 sourcebook promotion, 33 playtesting and feedback): built as 0.8.0; passed live on ONE installation 26 Dec 2026
- [~] Stage 4 acceptance: every part exercised live on one installation as an administrator; the repeat with optional modules disabled done with the Codex and Eldritch Arts off (K62). NOT done: a second installation, a non-administrator, the items under K45, K49, K56, K61
## Regression, interface review, guides (brief 34 to 38): done as 0.8.1 on 26 Dec 2026, as far as one installation allows
- [x] 34 Interface: measured at 1366 x 768; three faults found and fixed (unreadable plain buttons, warning colour contrast, window stuck on "Checking…"). Not re-measured: K68
- [x] 35 Safety: module switched off (imported actors, pictures and Shared compendia all still usable); fails safely with GitHub unreachable; no downloaded code is run (by design, unchanged)
- [x] 36 Automated: 136 tests; mutation 119 of 119 on the full run plus 3 new, each caught; lint clean; 1,000 synthetic entries measured (`tools/perf.mjs`)
- [x] 36 Live: module off; Fiends & Fables off; GitHub unreachable in a running session; forced re-download. Not run: K67
- [x] 37 Release preparation: workflow, manifest, zip builder and changelog in place and checked by reading. Graham authorised a release on 26 Dec 2026 ("do a release that Lewi can download"): 0.9.0 published from `main`
- [x] 38 Four guides written: `docs/ADMINISTRATOR_GUIDE.md`, `GAMESMASTER_GUIDE.md`, `DEVELOPER_GUIDE.md`, `FRIEND_HANDOUT.md`
- [x] 40 `docs/IMPLEMENTATION_AUDIT.md`: every section of the brief against what exists and how it was proven
- [ ] 41 Definition of completion (two Gamesmasters on separate installations): NOT met. Needs Lewi-88 invited, set as Contributor and installed

## Working notes for the next session
- Source: branch `regression-guides` (from `stage4-review`), module 0.9.0 (released). Stage 4's four parts are built. Next: section 34 onward (interface polish, regression, the four guides, release), which need Graham's go-ahead for the release. `main` stays empty: a push to `main` publishes a release.
- Tests: `npm test` (136); `node tools/mutate.mjs` (122, about 11 minutes: run it in the background, it outlasts a 10-minute command with `TRGSL_FAST=1`; never import the file, it starts a run); `npm run lint` (needs network)
- Review test data left in place (26 Dec): `feedback/2oBpxPSr2pN4cFXr/…` (one record, reviewed) and `reviews/2oBpxPSr2pN4cFXr.json` (Playtesting, Fiends & Fables II) for the test goblin.
- Search test data left in place (25 Dec): world items "ZZ SL Test Pick", "ZZ SL Test Fire Line", "ZZ SL Test Feat" and their library entries (tag zz-test); a third "ZZ SL Val Goblin" (imported from the preview); saved search "ZZ test things" for Testing Dude.
- Validation test data left in place (25 Dec): world actors "ZZ SL Val Goblin" (source, recorded DP set to 150) and its imported copy; library entry actors/creatures/2oBpxPSr2pN4cFXr; marks on "ZZ SL Captain Veyra" and its Ashen variant.
- Calibration method worth repeating after any change to validate-live.mjs: run `validateData` over every official compendium document in the Test world and expect no validator failures and no new findings (25 Dec: 5,788 documents, 2 flagged, both real).; build: `node tools/build-zip.mjs`.
- Installed in the Test world = this branch. Foundry still lists it as 0.1.0 until the world is next relaunched.
- Scene and macro test data left in place (25 Dec): world scenes "ZZ SL Lava Test" (source, id oxymsPAfMRGH1YFW) and its imported copy (iWhwQEAiwPBcPltI, one token and an aura region added, one wall edited); world macros "ZZ SL Macro" (source) and its imported copy (edited); library entries scenes/OiqyJaAksxnYscnw (rev 2) and macros/dxSh5JpU7XiH0DKU (rev 2).
- Earlier test data left in place: world actors "ZZ SL Captain Veyra" (published source), "ZZ SL Captain Veyra (Ashen)" (variant), "ZZ SL Veyra (campaign copy)" (imported copy, deliberately two revisions behind); `worlds/test/zz-shared-library-test/`; backups in `Data/trg-shared-library/backups/`; in the library: Veyra at revision 8, Ashen at revision 4, one approved proposal record, `contributors/snowtroll75-debug.json` (display name "Graham").
- NEVER update a world document with `recursive: false`: the core reuses an update's options for its own follow-up update (conviction bookkeeping), which then replaces the whole `flags` object. Use a merging patch (`apply-plan.mjs`).
- `game.actors.importFromCompendium` keeps the compendium ID when it is free in the world; pass `{ keepId: false }` for a fresh one.
- Live-test route and core facts: see the Stage 2 notes in git history; unchanged.
