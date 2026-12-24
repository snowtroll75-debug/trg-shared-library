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
- [ ] **Stage 1 acceptance in Foundry (Test world)** — not run
- [ ] Live sign-in — blocked on the GitHub App and relay upload
- [x] Pushed to GitHub as branch `stage1-foundation` (not `main`: a push to `main` publishes a release)
- [ ] 9 Drag-and-drop from shared packs, identifier preservation, cache rebuild — with Stage 2 import
## Stage 2 — publishing and synchronisation: not started
## Stage 3 — ownership, revisions, dashboard: not started
## Stage 4 — validation, Codex, search, promotion: not started
## Regression, documentation (four guides), release: not started

## Working notes for the next session
- Source: `/home/claude/trg-shared-library` (git, branch `main`, not pushed). Handover zip: `trg-shared-library-0.1.0-dev-source.zip`.
- Tests: `npm test`; `node tools/mutate.mjs`; build: `node tools/build-zip.mjs`.
- Foundry data is at `C:\FoundryData\Data`. Install route and Test-world login are in the project's ways-of-working notes.
- The settings menu and the Settings-tab button both open the wizard for now; the dashboard (Stage 3) takes the button over.
