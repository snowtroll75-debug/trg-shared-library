# Test results

Kinds of evidence are kept apart: **automated** (Node, against a simulated GitHub and relay), **static**, **simulation**, **Foundry runtime**, **cross-installation**, **pending**.

## 0.10.0 — publish an item from a sheet, 29 December 2026
- **Automated:** 138 of 138 pass, 2 of them new (carried items' actions; what is left behind). The 4 new mutations are caught; the other mutations were not re-run in full.
- **Foundry runtime** (Test world, core 3.721.122): a worn wand with 5 of 12 PP on a character was published from its row; the preview listed Equipped and Charge as restored; the shared entry came out unequipped with 12 PP and the wand on the sheet was unchanged. Its menu then offered Update and Publish as Variant, and its own window had the Shared Library button. A player saw neither entry. The test entry was deleted from the library.

## Stage 1 — 24 December 2026, module 0.1.0 (unreleased)

### Automated (run: `npm test`) — 34 of 34 pass
| Area | Tests | What is covered |
|---|---|---|
| Sign-in (`tests/auth.test.mjs`) | 10 | device flow pending / slow_down / declined / expired / cancelled / unused code; relay unconfigured, down, wrong client; token fresh, renewed, stored; two renewals at once use the refresh token once; dead refresh token signs out; pasted-token shapes; sign-out and invalidate; a session description never carries a token |
| GitHub client (`tests/github.test.mjs`) | 13 | connection test (private + write, empty repository, public refused, read-only Viewer); revoked token; signed out makes no call; offline; conditional tree request (304); missing and invalid JSON; rate limit wait and give-up; bounded retries; multi-file commit with removal; **two Gamesmasters publishing from the same head: second refused, first intact, retry succeeds**; read-only account cannot commit |
| Foundation (`tests/foundation.test.mjs`) | 11 | built-in connection details; pack table against the brief and the system's real item types; pack planning (no duplicates, wrong type left alone); compatibility; sourcebook detection by real ID; setting defaults per the brief; players see no GM client settings; wizard field checks; credential masking in logs, errors and diagnostics; no dynamic code, tokens handled in one file only; manifest |

### Mutation check (run: `node tools/mutate.mjs`) — 16 of 16 caught
Each mutation breaks one rule in a scratch copy (force-push allowed, public repository accepted, token leaked in the session description, tokens unmasked, auto-publish on by default, and so on) and the suite must fail.

### Relay (PHP 8.3 built-in server, local) — 8 of 8 as expected
`php -l` clean. GET 405; preflight 204 with CORS header; unknown action 400; bad JSON 400; wrong client 403; unsupported grant 400; missing device code 400; unconfigured 500.

### Static
`node --check` on every module file; every text key used in code and template exists in `lang/en.json`.

### Foundry runtime — Stage 1 acceptance, PASSED
24 December 2026. Graham's PC, Foundry 14.367, world "Test", TRG Prime 3.721.99, GM user Testing Dude, player user PC Tester. Installed by copying the build to `Data\modules\trg-shared-library`, returning to setup and relaunching.

| Check | Expected | Observed |
|---|---|---|
| Installation | Foundry lists the module after a relaunch | Listed at setup; enabled in Test |
| Error-free launch | No console error from the module | None. (The only errors are Foundry's own notices about unrelated folders in `Data\systems` and `Data\modules`.) |
| Core operation | Core packs and actors unaffected | Core spells pack reads 692; actors prepare; official packs all still locked |
| Built-in connection | Repository, branch, relay, client ID prefilled | All five prefilled; nothing typed |
| Wizard | Ten steps render in TRG colours; gates hold | Rendered; "Sign in before going on." held the Sign-in step |
| **Live device sign-in through the relay** | A code is issued; the wizard continues by itself once it is entered at GitHub | Code issued; Graham entered it; "Signed in as snowtroll75-debug"; token of the App's user kind with a refresh token |
| **Connection test, real private repository** | All five lines green | Signed in; repository found (private); private: yes; may publish: yes; branch readable: 1 file |
| Shared compendia | 21 created, in one folder, locked, GM-only | 21 created; folder "TRG Prime – Shared Library" (#4b1019); every pack locked; PLAYER and TRUSTED: NONE |
| No duplicates | A second run creates nothing | 0 created, 21 present, 1 folder |
| First contact | Reports an uninitialised library | "not been initialised yet"; 0 documents, 0 artwork |
| Persistent settings | Survive a reload | setupComplete, contributor name, session and 21 locked packs all present after reload |
| Credentials | In this browser's storage only | Not in world settings, other local storage, diagnostics, flags or chat |
| Offline | Status says offline; packs open; session kept | With GitHub and the relay made unreachable: "offline"; a shared pack's index opened; still signed in; "connected" again afterwards |
| Player restrictions (PC Tester, separate origin) | No controls, services, packs or credentials | No API, no sidebar button, 0 shared packs visible, no folder, nothing in storage, setup menu restricted |
| World unchanged | Only the intended setup | Actors 28→28, items 0→0, scenes 3→3, messages 3341→3341, world time 128→128, still paused; packs 130→151 (the 21 shared); `world.custom-magic-items` untouched |

**Two defects found live and fixed, then re-checked:**
1. The Settings-tab button never appeared: the sidebar is drawn before `ready`, and the button waited for `ready`. Now added from both the render hook and `ready`. Re-check: present, first in the list, beside Codex.
2. A stale "Sign in before going on." line stayed on screen during a sign-in. Now cleared when a sign-in starts.

Note on the offline check: it is a simulation (the page's network calls to GitHub and the relay were made to fail); the PC was not disconnected.


## Stage 2 — 24 December 2026, module 0.2.0 (unreleased), branch `stage2-publishing-sync`

### Automated (`npm test`) — 73 of 73 pass (34 from Stage 1, 39 new)
| File | Tests | What is covered |
|---|---|---|
| `tests/serialise.test.mjs` | 18 | shared IDs; checksum; restored state and live maximums; "as it is now"; temporary against permanent effects; nothing of the world travels; embedded IDs, system data, flags and both compendium UUID forms kept exactly (a real Fiends & Fables Goblin Warrior, 14 items); GM notes; scripts and world links; options; categories; artwork classification, dedupe, placeholders, refusal of a non-picture; the brief's dependency example; circular links; refusal of damaged, renamed, private or too-new entries |
| `tests/publish-sync.test.mjs` | 18 | A publishes (custom art, magical weapon, spell, abilities), B receives it mechanically identical; the reverse with a variant, original byte-for-byte unchanged; same-name documents; **two GMs publishing at the same moment, neither lost**; update, not-owner, stale copy, no-change, ID already taken, refiling; linked documents published together; missing sourcebook and broken links reported; incremental sync; interrupted sync resumes; hand-edited files refused; bad artwork refused and retried; settings that hold content back; category and single-entry sync; one job per world, expired lock, cancel; offline and revoked; queue revalidation; notification wording; 1,000 entries |
| `tests/links.test.mjs` | 3 | which menu action appears where (GM, viewer, player, own entry, imported copy, shared entry, official compendium entry); an imported copy's link; every text key has wording; CSS scoped to the module |

### Mutation check (`node tools/mutate.mjs`) — 44 of 44 caught
16 from Stage 1 and 28 new: ownership published, world ID published, GM notes always published, temporary conditions published, scripts published, calculated maximum ignored, other modules' data published, damaged entry accepted, wrong file name accepted, ownership accepted, non-picture uploaded, artwork uploaded twice, sourcebook art not a requirement, anyone may overwrite, stale copy overwrites, concurrent publication not retried, ID reuse, double queueing, no validation on download, artwork checksum unchecked, everything re-downloaded, two clients at once, archived entries deleted without the setting, lock held for ever, lock never released, disabled sourcebook not reported, copy may overwrite the original, players offered actions. The first run caught 41 of 45; four gaps were closed with new assertions and one badly formed mutation was dropped.

### Performance — simulation only (Node, simulated GitHub, no network, no Foundry)
1,000 synthetic creatures of 30.5 KB each. Publish in 10 commits: 6.6 s. First sync: 3.9 s, 1,002 requests. Incremental sync with nothing changed: 5 ms, 2 requests. Planning 1,000 entries: 2 ms. Real figures will be dominated by GitHub's response time and Foundry's compendium writes; **not measured in Foundry**. Search responsiveness, memory use and start-up impact: not measured (search is Stage 4).

### Foundry runtime — Stage 2 pass in the Test world (one installation)
24 December 2026. Graham's PC, Foundry 14.367, world "Test", TRG Prime 3.721.99, Fiends & Fables 0.50.6, user Testing Dude, signed in as snowtroll75-debug. "Gamemaster" was also connected throughout. The module's files were replaced and the page reloaded; the world was not relaunched.

| Check | Expected | Observed |
|---|---|---|
| Launch with Stage 2 code | No error from the module; still signed in; connection test green | Signed in; all five lines green; no module error in the console |
| Context menu (actor directory) | Publish to Shared Library on an unlinked actor | Present, with "Shared Library…". First build listed all applicable actions and the menu ran off the top of the window: shortened (K16) |
| Test NPC | Custom portrait and token, magical weapon, spells, abilities | "ZZ SL Captain Veyra": Goblin Elite + Flametooth (Potency II, Flaming I) + Burning Hands + Magic Missile; two custom PNGs; injured to 21 of 83 HP, 3 of 12 PP; a 3-round effect; a private GM note |
| Publishing window | Fields, options, preview, warnings | Category Bestiary; level 4, Effective Level 3; 3 files (74 KB entry, 10 KB and 8 KB pictures); "Hit points 21 → 83", "Power points 3 → 12"; temporary effect left out; 3 GM-only fields left out; Fiends & Fables listed as installed |
| Publish | One commit to the private repository | Commit `1028fe2`: entry, 2 pictures, `manifest.json`, `index.json`. 9.1 s including the follow-up sync |
| What reached GitHub (read from a clone) | No private or world data | HP 83, PP 12; GM notes, role and details notes blank; no user ID, no `worlds/` path, no ownership, no token; pictures' SHA-256 equal their file names. The original document ID is recorded on purpose (`origin.documentId`) |
| Receiving side: notification | "New shared content is available. 1 new creature." with three buttons | Shown (after removing the entry from the local compendium and turning automatic download off) |
| Synchronise All | Entry arrives; compendium locked again | 1 added, 3 requests, 1.2 s; pack locked; artwork reused |
| Shared compendium entry | Read-only; pictures load from `trg-shared-library/assets` | Update refused by Foundry (locked) ; both pictures HTTP 200, byte sizes equal to the originals |
| Import into the world | New world ID, embedded IDs kept, independent copy | New ID; all 22 embedded IDs equal; flagged as a copy of revision 1; actors 29 → 30 |
| **Original against imported** | Equal apart from regenerated identifiers and temporary state | 22 derived values equal (level, HP and PP maximums, attack 10, defence 21, saves, attributes, skills, speed, senses, size, token sight). Stored data: every item's system data, flags and effects equal; only differences are effect timestamps, current HP and PP, the three private text fields and the token picture's path |
| Place on a scene | Token uses the shared picture | Placed on "ZZ SW Sweep" beside the original; token picture from the shared store |
| **Attack** (imported creature, Flametooth) | Core automation runs | Target picker; avoidance flat check; attack 33 against DC 21 with Flametooth +2 and Weapon Focus +1; Minor critical; injury roll; 8 slashing applied; "Flaming I — 2 fire damage" |
| **Cast a spell** (Magic Missile) | Core automation runs | Refused at first for both the original and the copy ("needs a free hand": sword and shield). With the shield lowered: AP choice, target picker, warp and overcasting dialogs, casting check 18 against DC 17, 2 PP spent (12 → 10), 2 force damage applied, Soul Drain from overcasting |
| **Abilities** | Cards and automation | Nimble Escape: reaction card. Power Attack: "queued (2 AP) … +2d8 damage" |
| Play leaves the library alone | Shared entry unchanged | Shared entry still 83 HP and 12 PP after the token took damage and spent PP |
| **In reverse: variant** | A separate entry; original unchanged; no artwork uploaded twice | "ZZ SL Captain Veyra (Ashen)" published from the imported copy: preview showed 1 file and "2 pictures are already in the library"; commit `cf18663`; parent recorded; original entry still revision 1 and 83 HP |
| Update Shared Entry | New revision by the owner | 1.0.0 → 1.1.0, revision 2, note recorded; shared entry 85 HP; the imported actors untouched |
| Version History, Validate, Check Dependencies | Reports | Two revisions with "(yours)"; structural checks pass; 26 requirements, none missing |
| Compare with Shared Version | No differences when in step; a change shown | First build reported 10 false differences (key order) and then 1 (a token default): both fixed. A changed language field is shown |
| Offline (simulated: GitHub and the relay made unreachable) | Publication queued; sync says offline; compendia usable; sent on reconnection | Queued (request only, no content); sync "GitHub could not be reached."; entry opened from the pack; status "offline"; on reconnection 1 sent, revision 3 (1.1.1), queue empty |
| Compendium menus | Shared entry: read-only actions. Official entry: publish | Shared: "Download This Entry Again", "Shared Library…". `trg-prime.spells` entry: "Publish to Shared Library" |
| Sheet header | One "Shared Library" control | Present in the header drop-down; opens the list of eight actions for a linked actor |
| Library window | Status, changes, queue, compendia, history | Renders; two styling faults fixed (unreadable primary button, dark table) |
| Player (PC Tester, separate origin) | Nothing of the library | No API, no button, no shared packs, no folder, no menu entries, nothing in storage |
| World afterwards | Only intended changes | Two "ZZ SL" test actors added (28 → 30); my two tokens removed; all shared packs locked; official packs locked; `world.custom-magic-items` still 4; queue empty; lock clear |

**Defects found live and fixed, each re-checked:** (1) a caster was published with 0 PP because `pp.max` is calculated and stored as 0: restoration now uses the live actor's maximums; (2) the GM who created a document was reported as a player owner; (3) the directory menu was taller than the window; (4) the publishing window could open with an empty preview; (5) a sword's `loaded: false` was "restored" to true: now left alone; (6) Compare's false differences; (7) two styling faults.

**Not exercised live:** a second real Gamesmaster client contending for the lock; the timer firing; journals, roll tables, items published on their own, bulk folder publication; "Linked documents from this world"; a missing sourcebook on the receiving side; an 8-hour token renewal. All but the last are covered by automated tests only.


## Stage 3 — 24 December 2026, module 0.3.0 (unreleased), branch `stage3-ownership-dashboard`

### Automated (`npm test`) — 92 of 92 pass (19 new)
| File | Tests | What is covered |
|---|---|---|
| `tests/roles-diff.test.mjs` | 10 | who has which role; the brief's permission table; the guard on authorised pushes (publish, update by owner / editor / administrator, archive, propose, manage, refile) and on 20 denied attempts, each with its reason; proposals decided only by owner or editor; a self-promotion in the same push gains nothing; the data-repository copy of the rules is byte-identical; **the brief's conflict example (65 / 70 / 75, 12 / 14 / 12, 18 / 18 / 19)**; embedded items matched by ID with duplicate names; structural changes never merged silently; play state and key order are not differences; the local-update patch touches only what differs and never another flag scope, the link or current hit points |
| `tests/stage3.test.mjs` | 9 | first publisher becomes administrator; Viewer refused, admitted by an administrator, deactivated again; last administrator protected; ownership and editor updates; ownership transfer; revisions kept, fetched, restored as a new revision; **two GMs from 1.0.0, A publishes 1.1.0, B stopped before any write**, merged and published; Retain Local explicit and auditable; proposals (submit, approve with credit, outdated, reject with reason, withdraw, refusals); archive with dependents, restore, deprecate with replacement, permanent deletion; simultaneous archive and publication; **the guard script run on a real git repository** (good push passes; bad push undone in a new commit, recorded, history kept) |

Every library operation in `stage3.test.mjs` is also put to the guard's rules straight after it commits: the module never makes a change the guard would undo.

### Mutation check — 66 of 66 caught
Stage 1 and 2 mutations (three re-anchored after the publisher was reworked) and 25 new ones: anyone may overwrite / archive / delete / change roles; a Viewer may publish; an update keeps no history; an outdated proposal overwrites; anyone may withdraw; last administrator removable; guard reads roles from the push being judged; guard lets anyone update, drop history, delete, skip revisions; an Editor has an Administrator's powers; a deactivated contributor keeps their role; structural changes merged silently; a conflict resolved silently; play state treated as design; a local update may replace the link, reset hit points, leave stale flags. One slip in the harness itself (the new mutations were first appended to the wrong list, so "41 of 41" was reported without running them) was caught by reading the output and corrected before this figure.

### The real data repository replayed through the guard
The private repository's own history (17 commits made by the module today) judged commit by commit with `judgePush`:
- As the real pusher (administrator): **15 accepted, 2 refused.** Both refusals are updates made by module 0.2.0, before revisions were kept ("The previous revision must be kept"). Every change made by 0.3.0 is accepted. This is K21.
- The same commits as if pushed by an unrelated Contributor: 16 of 16 refused. As a Viewer: 16 of 16 refused.

### Foundry runtime — Stage 3 pass in the Test world (one installation, one account: administrator)
Graham's PC, Foundry 14.367, world "Test", TRG Prime 3.721.99, user Testing Dude, signed in as snowtroll75-debug.

| Check | Expected | Observed |
|---|---|---|
| Role | Read from the library | Administrator (the account that initialised the library) |
| Dashboard | Fourteen areas render with real data | All fourteen rendered; totals 2 documents, 2 creatures, 1 contributor; connection, role, last sync, counts; Browse, My Contributions (update / open / history / deprecate / archive per row), Recent, Favourites, Updates, Pending, Proposals, Conflicts, Dependencies, History, Contributors, Diagnostics (no credential shown), Settings |
| Update keeps history | Previous revision stored | Revision 4 published; `archive/revisions/…/3.json` present |
| Revision not kept | Clear refusal | Revision 1 (published by 0.2.0): "was not kept" |
| Restore | A new revision with the old content | Revision 3 restored as revision 5 (1.2.0), note "Restored revision 3", change summary "hp.other: 19 → 18" |
| **Conflict** | Stopped before upload; side by side | Source at revision 4, library at 5: publishing window blocked with "Resolve the conflict…"; window showed languages (changed by you) and hit-point modifier **19 / 21 / 18** (changed by both); Apply refused until the conflict was decided; then published as revision 6, "Merged with revision 5"; the author's picture path, flags and current hit points unchanged |
| **Update Local Copy** | Preview, backup, play state kept | Imported copy at revision 5, library at 6: listed under Updates; preview showed two library changes and the local rename; after Apply: languages and modifier updated, name kept, **current hit points still 40**, maximum recalculated to 89, all 22 item IDs the same and an untouched item not rewritten, all three flag scopes present, link at revision 6, backup file written |
| Copy state | Named in the brief's terms | "Locally Modified Copy" after the rename; "behind" once the library moved on |
| Proposal | Entry untouched until approved; credit recorded | Submitted from the copy; entry unchanged; approved: revision 7 "by snowtroll75-debug (approved by snowtroll75-debug)"; listed under Proposals as Approved. (Same account on both sides: K24.) Then put back by restoring revision 6 as revision 8 |
| Archive and restore | Leaves campaign copies and local compendia alone | Ashen archived: index "archived", still in this world's compendium, world actor untouched; restored as revision 2 |
| Deprecate | Marked with its replacement; reversible | Revision 3 "deprecated", replacement recorded; reinstated at revision 4 |
| Permanent deletion | Administrator; entry gone from the library, copies kept | A throwaway item published then deleted: gone from index and tree; the world item and the local compendium entry remained until I removed my own test data |
| Contributors | Record written | `contributors/snowtroll75-debug.json`, administrator; shown in the Contributors area |
| Import a specific version | Independent copy of that revision | Revision 4 imported with a new world ID, 22 items, shared pictures; removed again |
| History window | Revisions, change summaries, three actions | Eight revisions listed with summaries; Import This Version, Compare with Current, Restore This Version |
| Console | No error from the module | None |

**Defects found live and fixed, each re-checked:**
1. **Update Local Copy removed every flag from the document**, the link and the Fiends & Fables data included. Cause: the update used "replace, don't merge", and the core's own follow-up update (conviction bookkeeping) reused that option and replaced the whole flags object. The two test actors were restored from the backups the module had written. The update is now a merging patch of only what differs, planned by tested pure code, and a test forbids the option.
2. The author's own picture path was shown as a change against the library's stored copy of the same picture. Pictures are now compared by checksum.
3. The dashboard kept showing the library as it was before this client's own last publication.
4. An imported copy took the compendium entry's ID as its world ID; my own import now asks for a fresh one.
5. The system's conviction bookkeeping flag made an untouched copy look modified.

**Not exercised live:** any refusal by role (K20); proposal reject and withdraw; Keep Remote Version; Retain Local Changes; a structural conflict; the archive, deprecate, delete and contributor dialogs (their operations were called directly); the guard inside GitHub Actions.

### Cross-installation — NOT RUN
The brief's Stage 2 acceptance asks for two independent installations. One PC and one GitHub account stood in for both Gamesmasters. Still to do with the second Gamesmaster: sign-in from another PC, receive the notification there, import, play, publish a variant back.
### Pending
- Token renewal after 8 hours, and a revoked authorisation, against the real GitHub (both covered by automated tests only).
- A second Gamesmaster's sign-in from another PC.
- Update of an installed copy with retained content (first possible at 0.2.0).

## Guard installed in the data repository — 25 Dec 2026
Commands and what they returned (data repository `snowtroll75-debug/trg-shared-library-data`, branch `main`):
- Local dry run of the guard on the installing commit (`GUARD_NO_PUSH=1`): as `snowtroll75-debug` accepted (administrator); as `claude[bot]` and as `lewi-88` refused (viewer, three files).
- `git push origin main` → `7b95b54..173bf8b`. GitHub check run `guard` on `173bf8b`: **completed, success**. No undo commit appeared.
- Deliberate bad push `301ee63` (entry `lVeNrowCOEzN0mHR` revision 4 → 9, nothing else). Check run `guard`: **completed, failure** (as designed). 80 seconds later `main` head was `f1661ae` "Guard: undid a push by snowtroll75-debug (2 rules broken)"; `git diff 173bf8b f1661ae` = one added file, `archive/guard/2026-12-25T11-12-32-984Z.json`, naming both broken rules. The entry is back at revision 4.
- Not checked: a push by an account that is not an administrator (none exists yet); the "library changed again before the undo" path live (unit-tested only); the Actions settings page (the workflow's own `permissions: contents: write` was enough, shown by the undo commit landing).
- `npm test` after the record changes: 92 of 92. Not re-run today: the mutation check, anything in Foundry. No module code changed.

## Scenes and Macros — 25 December 2026, module 0.4.0 (unreleased), branch `scenes-macros`
### Automated
- `npm test`: **100 of 100** (92 before; 8 new in `tests/scenes-macros.test.mjs`; one old assertion changed, which had used "Macro" as its example of a type the library does not share).
- `TRGSL_FAST=1 node tools/mutate.mjs`: **78 of 78** caught (12 new). The first run caught 77: "tokens are patched" survived, so an assertion was added.

### Live, Test world, Foundry 14.367, signed in as snowtroll75-debug (administrator), one installation
- After installing the files and reloading: compendia Shared Scenes and Shared Macros existed, locked, in the module's folder, players NONE. Nothing was done by hand.
- Test scene "ZZ SL Lava Test": a copy of Badlands Lava Flow (503 walls, 5 tokens, an aura region) with a custom background, a light, a map note, and a region with an `executeScript` and a `pauseGame` behaviour.
- Publish window for it showed: category Scenes; the warning that the script behaviour is not shared; "5 token(s) … not shared"; "Regions tied to a token are not shared: Marilith: Aura of Command"; contents 1 level, 503 walls, 1 light, 1 map note, 1 region; document 195 KB.
- Published (commit `7e9419f`, guard: success). In the library file: no `tokens`, behaviours `["pauseGame"]`, 503 walls, none of `active/navigation/playlist/journal`, the script text absent. In the Shared Scenes compendium: 0 tokens, background and thumbnail under `trg-shared-library/assets/`.
- Import Local Copy: a world scene with 503 walls, 0 tokens, not active, not in navigation, linked as a copy.
- Script macro "ZZ SL Macro" (3 lines, with an HTML string containing `onclick`): publish window showed the script warning; published (`e3328bf`, guard: success); the compendium copy's command is identical to the source. Importing it showed "…is a script macro written by snowtroll75-debug. Read its code before you run it…". The macro was never run.
- Scene update: moved a wall, darkness 0.6, light removed; published as revision 2, version 1.1.0 (`faaddc1`, guard: success). On the imported copy (to which a token, a region with a script and an aura region had been added, and navigation switched on): state "behind"; Update Local Copy changed 1 wall, removed 1 light, set darkness, wrote a backup, and left the token, the aura region and navigation as they were. It removed the added region that held a script (K36).
- Found and fixed: every imported scene and macro read as "Locally Modified" (10 false differences on the scene: defaults Foundry adds to a stored scene, and `_stats` on region behaviours; 1 on the macro: `author`). After the fix: 0 differences for both; 1 after editing one wall; 1 after adding a line to the macro.
- Also fixed after seeing it: the artwork option was labelled "Pictures in text" for a scene's map; Level showed 0 for scenes and macros.
- Macro update published as revision 2, 1.0.1 (`f702f6a`, guard: success); revision 1 is kept and readable (3 lines against 4).
- Dashboard: Scenes 1 and Macros 1 cards; both entries in Recent publications and under Browse Library, with Scenes and Macros in the category filter. Right-click on the scene in the Scenes directory: Update Shared Entry, Update Local Copy, Publish as Variant, Shared Library….
- Console: no errors in the buffer at the end; 19 earlier messages had already dropped out of the buffer unread, so "no errors" is not established for the whole pass.

### Not checked
- See K39. In particular nothing here was done on a second installation or as a non-administrator.
- The 0.3.0 live pass was not repeated after these changes; the automated suite is the evidence that actors, items, journals and tables still behave.

## Stage 4, part 1: mechanical validation — 25 December 2026, module 0.5.0 (unreleased), branch `stage4-validation`
### Automated
- `npm test`: **108 of 108** (8 new in `tests/validation.test.mjs`).
- `TRGSL_FAST=1 node tools/mutate.mjs`: **90 of 90** caught (12 new).
- `npm run lint` (ESLint `no-undef` over `module/` and `scripts/`): clean. It was added after a live run showed 685 "Validation could not be carried out" findings: a helper had been deleted while still called. The validator reported its own failure instead of crashing, as designed, but no Node test could have seen it.

### Calibration against official content (Test world, Foundry 14.367, TRG Prime 3.721.99, Codex module 0.21.2)
- `validateData` over every document in every system and sourcebook compendium of types Actor, Item, Scene, Macro, JournalEntry and RollTable: **5,788 documents in 7.4 s**. Verdicts: 5,472 Passed, 314 Information, 2 Warning, 0 validator failures.
- Active Effect changes checked: 7,686; flagged: 0.
- The two flagged: Arcane Lich (the Codex's own two problems; no Design Point total) and Dusky Muck (Reflex recorded 4, calculated 3).
- Three checks were dropped or changed because official content failed them: field types against the system template (2,011 false errors: `castAP` text, `uses` number); Active Effect keys tested on the document itself (always true, because applying an effect creates its path; now tested on a blank actor); key must exist exactly (72 creatures use `…initiative.circumstance`, which the system honours; now the group must exist).
- The Codex's design review on items without a design record: prompts on 60 of 60 spells, 60 of 60 feats, 40 of 40 abilities sampled, so it is not run on those.

### Altered copies of an official creature (Ankheg, Queen), in memory; the world's actor and item counts were unchanged and the data passed in was byte-identical afterwards
| Change | Verdict | Finding |
|---|---|---|
| none | Information | (statistics listed; Design Points 224.6 and Effective Level 8 pass) |
| recorded DP 200, EL 6 | Warning | Design Points: recorded 200, calculated 224.6; Effective Level: recorded 6, calculated 8 |
| type "mech" | Critical | The system has no Actor of type "mech" |
| name removed | Critical | The system cannot open this document (name: may not be undefined) |
| embedded item of type "raygun" | Error | "Laser" is of a type the system does not have |
| an item's picture set to a number | Error | "Beast" is not accepted by Foundry; statistics and Codex not compared |
| effect key `system.combat.atack.total` | Warning | changes a value the system does not have |
| effect key `system.combat.attack.totl` | Information | not detected (K41) |
| link to a compendium that is not installed | Warning | A linked document cannot be found on this PC |
| recorded Hit Points 999 | Warning | Hit Points: recorded 999, calculated 249 |
| strength "abc" | Warning | the Codex's own message "strength must be an integer between -10 and 20"; no total |

### Live flows
- Validate Content on "ZZ SL Captain Veyra": Warning, Hit Points recorded 83 (Fiends & Fables 2.7) against 89 calculated; Defence, Initiative and three saves pass; Effective Level 3 against 3 passes; "No Design Points are recorded; the Codex calculates 166".
- Mark as intended through the window, with a reason: verdict became Information, the finding stayed with who, when and why, the document's statistics were untouched.
- Publish window: "Validation: Warning. View validation". An update of a document whose library entry had moved on stayed blocked as before.
- New creature "ZZ SL Val Goblin" (recorded DP 150) published: the entry carries `validation` (status warning, 2 warnings, the Hit Points mark with its reason, system 3.721.99, Codex 0.21.2); index row `validation: "warning"`; the published document has no validation flag. Guard run on that commit: success.
- The same entry validated in the Shared compendium after a fresh download: the author's mark applies; Design Points 150 against 166 is the one open Warning. A mark made on this PC for the shared entry is kept in the world setting and applied.
- Import Local Copy of that entry: went through without a prompt (no Error).
- Found and fixed live: the author's marks were not carried into the compendium copy; a new mark alone was "unchanged" and could not be published; pale text in the report.

### Not checked
- K45. Also: the report for items, spells, scenes and macros was exercised only through the calibration run and unit tests, not looked at in the window; a non-administrator; a second installation.
- The earlier live passes (Stages 2 and 3, scenes and macros) were not repeated; the scene and macro publish path was not re-run with validation on. The automated suite is the evidence there.
- After the records above were written: the test scene (world and Shared compendium copies) and the test script macro were validated through the same path the publish window uses. Scene: Passed, usable. Macro: Passed, with the standing "Script macro, 4 line(s): the code is not analysed". Neither was republished with validation on.

## Stage 4, part 2: search, filters and preview — 25 December 2026, module 0.6.0 (unreleased), branch `stage4-search-preview`
### Automated
- `npm test`: **116 of 116** (8 new in `tests/search.test.mjs`). `TRGSL_FAST=1 node tools/mutate.mjs`: **98 of 98** (8 new). `npm run lint`: clean.
- One defect found by the new tests before anything ran live: an entry with no source produced a source filter option reading "undefined".

### Live, Test world, one installation, administrator
- Published three test items copied from official content under ZZ names (a weapon, a spell, a feat) and an update of the test goblin. The library's index then held facts for all four, for example the goblin: Effective Level 3, Design Points 166, level 4, Humanoid, Goblin, small, casts spells, land.
- Browse Library, by real change events on the controls: "More filters for… Creatures" offered Effective Level, Design Points, Level, Creature type, Race, Size, Traits, Casts spells and Movement, and not Immunities, Resistances, Weaknesses or Tradition (no creature in the library has them). Effective Level from 5: none. From 2 with Size small: the goblin. Clear filters: all 8 entries, and the button disabled again. Tag zz-test sorted by category: Feat, Fire Line, Pick; descending: reversed. Saved as "ZZ test things", cleared, loaded: the same three in the same order. Spells with damage type fire: the test spell. Text "invocation" (a trait): the test spell.
- Preview of the goblin: artwork and token, key facts, statistics (Hit Points 89, Power Points 12, Defence 21, Attack 10, Initiative 25, saves 11/10/4), four attacks with damage and traits, abilities, feats, spells, equipment, build. No input, select or text area in the window. Its buttons opened: Validation, Check Dependencies, View Version History, Publish as Variant, Compare with Shared Version; the full sheet opened with `isEditable` false; Add to Favourites toggled; Import made one world copy. The drag handle hands Foundry `{type: "Actor", uuid: "Compendium.world.shared-bestiary.Actor.2oBpxPSr2pN4cFXr"}`.
- Preview of the test macro shows its four lines of code as text; of the test scene, its thumbnail, 1 level, 503 walls, 1 map note, 1 region and its size. An ID that is not in the library: "This entry is no longer in the library."
- Fixed after seeing it: the preview's title bar had no name.

### Not checked
- K49. Also: a non-administrator, a second installation, performance with a large library (search is a filter over the index rows in memory; not measured).
- State of the Test world at the end of this part: every 0.6.0 file is installed except two written last, which could not be copied because the PC stopped answering: `module/preview-window.mjs` with the title-bar fix (so that fix is untested live) and `module.json` (the world still reports 0.5.0). Both are in the zip and on the branch.

## Stage 4, part 3: automation tests — 26 December 2026, module 0.7.0 (unreleased), branch `stage4-automation`
### Start of session
- The two 0.6.0 files left uninstalled on 25 Dec were copied to the Test world. The preview's title-bar fix was not looked at again.
### Automated
- `npm test`: **124 of 124** (8 new in `tests/automation.test.mjs`). `TRGSL_FAST=1 node tools/mutate.mjs`: **108 of 108** (10 new). `npm run lint`: clean.
### Live, Test world, Foundry 14.367, TRG Prime 3.721.99, administrator, one installation
- First attempt at a Strike by hand showed the system opens a dialog ("Shortsword — Versatile"); pressing its default button gave a real attack card (`flags.trg-prime.check.type = "attack"`, total 27). The run does the same and reports it.
- Run on "ZZ SL Val Goblin" (4.9 s): four attacks Verified with d20 and total; "10 damage with defences ignored removed 10 hit points"; healing 79 to 84; racial and heritage Active Effects Verified with the values that moved; "Humanoid: Death State" Partially verified (nothing moved); Shield (Defence 20 → 21, armour check penalty 0 → 1) and Chest Armour (Armour DR 0 → 1) Verified; nine items Untested with reasons. Before and after the run: actors 34/34, folders 8/8, chat messages 3354/3354, chat mode public/public, the goblin's hit points 21/21 and its data the same length.
- Through the window: four lines of explanation before anything runs; Run; verdict "Partially verified", 12 Verified, 1 Partially verified, 9 Untested; the result stored against the entry (revision 2).
- **Calibration on official creatures** (Fiends & Fables): 5, then 12, then 43 creatures (every seventh, plus Marilith). The 43: 27 Verified, 15 Partially verified, 1 Failed; 531 checks Verified, 15 Partially verified, 470 Untested; world counts unchanged afterwards; no sandbox folder or actor left; no dialog left open.
- Three faults in the tests were found this way and fixed, each of which would have been a false "Failed":
  1. Frightened was used for the condition test; the system reports it applied but the actor does not hold it outside an encounter (K55). Now Prone and Sickened 1.
  2. Marilith's weakness "cold iron" was dealt as cold damage. An entry is now a damage type only when it is exactly one.
  3. Shade Wraith's weakness to electricity met its immunity to non-magical attacks. Such a blow is now retried as magical, and reported Untested if still stopped. Re-run: "10 electricity damage removed 15 hit points (10 Electricity; weakness +50% -> 15)", cold "resistance halves -> 5", poison and subdual "immune — no damage".
- A probe actor made by hand during this work ("ZZ SL sandbox probe") and its cards were deleted.
### Not checked
- K51, K52, K56. The 43-creature calibration was run before fault 3 was fixed and not repeated in full afterwards (Shade Wraith and Marilith were re-run). No test was made with a player connected, so "roll cards go to the Gamesmaster only" rests on the chat mode being set, not on a player's screen being watched.

## Stage 4, part 4: feedback and sourcebook review — 26 December 2026, module 0.8.0 (unreleased), branch `stage4-review`
### Automated
- `npm test`: **133 of 133** (9 new in `tests/review.test.mjs`). `npm run lint`: clean.
- Mutation check, full run: 117 of 119. The two not caught: (1) "the guard lets anyone add feedback in any name" SURVIVED, because the test only tried accounts the guard refuses anyway; a test with a Contributor forging another's name was added. (2) an older mutation's anchor line had been edited; the anchor was updated. Both were then run singly: caught, caught. A full run after those two fixes was not repeated.
### Live, Test world, one installation, administrator
- Guard rules for the new files pushed to the data repository (`003814a`); guard run on it: success. The three commits made by the tests below (feedback, feedback reviewed, review status) ran through the guard without being undone.
- Feedback window on the test goblin: the form's six text fields, recommended Effective Level and recommendation; saved; the record shows revision 2, Open, "Approve after changes". The entry's revision stayed 2.
- Mark reviewed with a note: status Reviewed, by snowtroll75-debug, note kept.
- Sourcebook review tab: eight checklist lines; before any decision "5 item(s) need your decision" (no destination, no permission, automation partial, 2 contributor pictures, 1 feedback not reviewed). After setting Playtesting, Fiends & Fables II, permission recorded and marking the feedback reviewed: "2 item(s) need your decision" (automation partial; artwork).
- Export package and proposal generated from the live data without triggering the download: package 55,837 characters, format trg-shared-export, the goblin with its 22 items, 1 feedback record, 2 artwork references, the checklist; the proposal carries the "Nothing has been changed in any official repository" statement, destination, permission, review table, requirements (TRG Prime 3.721.99, Fiends & Fables Prime 0.50.6), duplicates, feedback and integration steps.
- Duplicate check against the installed official compendia: "power attack" as a feat finds Power Attack in `trg-prime.feats`; the goblin's own name finds nothing.
- Dashboard → Review and Feedback lists the goblin: Playtesting, Fiends & Fables II, feedback 0 open / 1.
- Found and fixed live: the two tabs did not switch (the action name "tab" is taken by Foundry's own tab handling).
### Stage 4 acceptance with optional modules disabled
- Test world reloaded with the Codex and Eldritch Arts switched off, then switched back on and confirmed active. With them off: signed in; validation of the goblin "Unverified: Design Points and Effective Level were not checked" with everything else checked; automation tests 12 verified, 1 partial, 9 untested as before; search by creature facts found it; preview opened with its nine sections and its name in the title bar (which also confirms the 0.6.0 title fix); the review checklist built (validation "to decide"); synchronisation ok.
### Not checked
- K61, K62; a second installation; a non-administrator.

## Regression pass, interface review — 26 December 2026, module 0.8.1 (unreleased), branch `regression-guides`
Kinds of evidence are kept apart, as the brief asks.
### Automated (Node, no Foundry, no network)
- `npm test`: **136 of 136** (3 new in `tests/regression.test.mjs`: read-ahead overlaps but never exceeds 4 and stores in order; one unreachable entry fails alone and is fetched next time; cancel stores nothing further).
- `npm run lint`: clean.
- Mutation check, full run of the 119 mutations as they stood at 0.8.0: **119 of 119 caught** (this is the full re-run that was owed after the two fixes on 26 Dec). The 3 new read-ahead mutations were each run singly: caught, caught, caught. (A first attempt at the single runs used a wrong test command that fails whatever the code; it was noticed because the unmutated code also "failed", corrected, and re-run.)
### Simulation: 1,000 synthetic creatures (`node --expose-gc tools/perf.mjs 1000`)
The real publisher, synchroniser and search against the in-memory stand-in for GitHub. This measures the module's own work only: not GitHub's response time, not Foundry, not a browser.
| Measure | Result |
|---|---|
| Publish 1,000 (20 batches of 50) | 7.4 s, 1,200 requests |
| Repository afterwards | 1,005 files, 52 MB, `index.json` 1.1 MB |
| Duplicate artwork | 1,000 entries using one picture stored it once |
| First synchronisation on a second installation | 1,000 added, 0 failed, 1,003 requests, 3.5 s |
| Synchronisation with nothing changed | 2 requests, 3 ms |
| Synchronisation with one new entry | 3 requests, 8 ms |
| Search over 1,001 rows | text 2.4 ms; tag with sort 0.4 ms; building the filter lists 0.5 ms |
| Memory | Node heap 164 MB holding both installations and the fake GitHub (not Foundry's memory) |
Not measured: Foundry start-up, Foundry memory, compendium write time at 1,000 (K66).
### Live, Test world, one installation, administrator
- **Forced re-download with read-ahead:** 8 entries, 10 requests, 2.0 s, 9 pictures reused, 0 failed.
- **Module switched off** (world reloaded): no module API, no stylesheet. The imported goblin still has its 22 items and 89 hit points, its sheet opens, its portrait and token pictures load (HTTP 200 from `trg-shared-library/assets/`, outside the module folder), its link flag is kept. All 23 Shared compendia still exist, locked, with their content; a creature imported from one arrives with 22 items and its four weapons. No console errors. The temporary import was deleted. Module switched back on.
- **Fiends & Fables switched off:** re-download of the goblin succeeds and reports 1 unresolved requirement; the Dependencies area lists "Fiends & Fables Prime: Installed but not enabled in this world. Needed for: automation data, content copied from its compendia." Switched back on; re-download reports 0 unresolved.
- **GitHub and the relay made unreachable in the running session** (the page's network calls to them refused): synchronisation stops with "GitHub could not be reached" and its recovery text; the window shows Offline, "Showing what was read last time", and the 8 cached rows; the Shared compendium is still readable. Calls restored: synchronisation ok, Connected, 8 rows. This is not an offline start-up (K67).
- **Found and fixed here:** the window stayed on "Checking…" with no rows when its data was ready before its first draw (reproduced, fixed, re-run: "Checking…" then "Connected" with 8 rows). The Connected label during an outage (now Offline).
- A test artefact worth recording: animation frames do not fire in the hidden browser pane used for these tests, so the window appeared not to refresh. The refresh now uses a timer, which also covers a Foundry tab left in the background.
### Interface, measured at 1366 x 768
- Central window, all 15 areas: no sideways scrolling; only History scrolls down; no text outside the window; no text under 11 px; no text below 4.5 to 1 contrast. (The contrast measure was checked against a known pair first: grey #777 on white gave 4.48.)
- Preview, Review, Validation, Automation windows: fit the screen at their opening size; at 560 x 420 nothing is clipped and nothing scrolls sideways.
- Faults found: warning text at 4.1 to 1; plain buttons (Close, Copy report, Show passed checks, Mark as intended) dark-on-grey or pale-on-grey from Foundry's default; a disabled button black. Fixed in the stylesheet, scoped to this module's windows; re-measured: none below 4.5 to 1; seen on a screenshot.
### State left in the Test world
- All modules as they were (Shared Library, Fiends & Fables, Codex, Eldritch Arts confirmed active). No new documents. Module files in `Data/modules/trg-shared-library` are 0.8.1.

## 0.11.0: Shared PCs — 30 December 2026, branch `feature/shared-pcs`
- Automated: 141 of 141 (3 new in `tests/pcs.test.mjs`); lint clean; 2 new mutations run singly, both caught. The older mutations were not re-run.
- Live, Test world, core 3.721.133, administrator, one installation:
  - On joining, Shared PCs was created by itself (24 compendia): locked, in the module's folder, no access for players.
  - A throwaway character: the publishing window offered PCs (selected) and NPCs. Published under NPCs; then Update Shared Entry with the category changed to PCs: revision 2, present only in Shared PCs, both compendia locked again. Imported from Shared PCs: type character, 12 items, 38 hit points, as the original.
  - The dashboard counts PCs. The entry was deleted from the library afterwards and the actor removed. The guard accepted the publish and the move; its run on the deletion was still queued when read.
- Not done: a second installation; a computer still on 0.10.1 seeing an entry in PCs (by reading the code it ignores it and keeps its index row).
- Released as 0.11.0 on 30 December 2026 on Graham's word; the workflow succeeded and the released zip carries the change. Throngar Redtusk moved from NPCs to PCs in the library (revision 2, document identical to revision 1).
