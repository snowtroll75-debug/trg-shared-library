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

## Stage 3 — ownership, revisions, dashboard: not started
## Stage 4 — validation, Codex, search, promotion: not started
## Regression, documentation (four guides), release: not started

## Working notes for the next session
- Source: branch `stage2-publishing-sync` (from `stage1-foundation`). `main` stays empty: a push to `main` publishes a release.
- Tests: `npm test` (73); `node tools/mutate.mjs` (44, about 70 s); build: `node tools/build-zip.mjs`. `TRGSL_FAST=1` shrinks the 1,000-entry test.
- Installed in the Test world at `C:\FoundryData\Data\modules\trg-shared-library` = this branch. Foundry still lists it as 0.1.0 until the world is next relaunched (the manifest is read at launch; Graham was connected, so it was not restarted).
- Test data left in place: world actors "ZZ SL Captain Veyra" and "ZZ SL Captain Veyra (Ashen)"; folder `worlds/test/zz-shared-library-test/`; two entries and two pictures in the data repository (commits 1028fe2, cf18663, cc07d9b, c424d4d). Removing library entries properly is Stage 3 (archive).
- Live-test route: built-in browser at `http://localhost:30000`, user Testing Dude; player check at `http://127.0.0.1:30000` as PC Tester. Internals: `await import("/modules/trg-shared-library/module/foundry.mjs")`.
- Core facts learned live: v14 effect duration is `{value, units}`; `pp.max` is derived (stored 0); `game.trgPrime.modules.helpers.rollWeaponAttack / castSpell` open the core's target and option dialogs; sheet controls appear in the header's drop-down.
- Data format: `docs/DATA_FORMAT.md`.
