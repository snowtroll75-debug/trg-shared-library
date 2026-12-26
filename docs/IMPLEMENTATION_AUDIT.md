# Implementation audit against the brief

Module 0.8.1, 26 December 2026. One line per section of `TRG_Prime_Shared_Library_Claude_Prompt.docx`.

**How to read "Proven":**
- **A** automated tests under Node (136; each rule also has a mutation that must be caught)
- **L1** run live in Foundry, in the Test world, on ONE installation, as an administrator
- **S** simulation
- **—** not proven

Nothing here has been proven on a second installation or by a second person. Detail and numbers are in `TEST_RESULTS.md`; every gap has a number in `KNOWN_ISSUES.md`.

| § | Brief | State | Proven | Gaps |
|---|---|---|---|---|
| 3 | Preliminary investigation | Done; assessment in the project docs | | |
| 4 | Module specification (`trg-shared-library`, v14, `trg-prime`) | Done. Version is 0.8.1, not 1.0.0: 1.0.0 is for the release Graham authorises | L1 | |
| 5 | Repository architecture; storage outside module folders | Done. Two repositories; pictures and backups under `Data/trg-shared-library/` | A, L1 | `index.json` is written by the publishing client in the same commit, not by a workflow |
| 6 | Module creation: manifest, settings, localisation, logging, migration | Done | A, L1 | |
| 7 | Authentication and security | Done: GitHub App device sign-in through a relay that holds no secret; pasted token as fallback; nothing logged or stored in a world | A, L1 | Token renewal after 8 hours seen only in tests. Revoked access: A only |
| 8 | Setup wizard | Done, ten steps, connection details built in | L1 | Not run by a second person |
| 9 | Shared compendia | Done: 23 locked world compendia, hidden from players | L1 | |
| 10 | Settings | Done, with the brief's defaults | L1 | |
| — | **Stage 1 acceptance** | Passed | L1 | |
| 11 | Context menus | Done: directories, compendium entries, sheet header, folders | L1 | Directory menu shows the main actions plus "Shared Library…", because Foundry clips a long menu (agreed) |
| 12 | Publishing interface | Done: preview, warnings, Publish / Save Draft / Cancel | L1 | |
| 13 | Serialisation, privacy, temporary state | Done | A, L1 | |
| 14 | Artwork | Done: checksum store, one copy per picture, sourcebook art by reference, placeholders | A, L1 | A picture over 20 MB not tried |
| 15 | Dependencies | Done: six classes, circular-safe, warnings | A, L1 | |
| 16 | UUIDs and references | Done: shared ID is the compendium ID on every installation | A, L1 | |
| 17 | Synchronisation | Done: on join, timed, manual, by category, by entry; lock; cancel; history | A, L1 | The timer firing by itself and two clients contending for the lock: A only |
| 18 | Offline | Done: queue, re-checked before upload; fails safely | A, L1 | An offline start-up: — (K67) |
| — | **Stage 2 acceptance** | Passed on one installation with one account standing in for both | L1 | **Needs two installations** |
| 19 | Contributors and roles | Done: four roles; guard workflow installed in the library and seen to undo a real rule-breaking push | A, L1 | A refusal *by role* has never happened live: only an administrator account exists so far |
| 20 | Version control | Done: every revision kept; history, compare, import, restore | A, L1 | |
| 21 | Local copies | Done: Update Local Copy with preview, backup, play state kept | A, L1 | |
| 22 | Conflicts | Done: detected before commit; three-way window | A, L1 | Keep Remote, Retain Local and a structural conflict: A only |
| 23 | Ownership and proposals | Done | A, L1 | Reject, withdraw, and approval by a different person: A only. Change of owner has no button (K63) |
| 24 | Deletion, archiving, recovery | Done | A, L1 | The dialogs themselves not clicked through live |
| 25 | Dashboard | Done: fifteen areas in one central window | L1 | |
| — | **Stage 3 acceptance** | Passed on one installation | L1 | Needs a second, non-administrator account |
| — | Scenes and Macros (asked for on 25 Dec) | Done | A, L1 | Tokens do not travel with a scene (K33: Graham's call) |
| 26 | Mechanical validation | **Partly.** Structure, effect keys, links, requirements, and recorded against calculated statistics are checked. The brief's long lists of fields have no rules engine behind them in TRG Prime, so they are reported as *not checked* rather than passed | A, L1 (5,788 official documents) | K40 to K44 |
| 27 | Codex integration | Done where the Codex exposes it: Design Points and Effective Level; works without the Codex | A, L1 | Items and spells only when designed in the Codex (K43) |
| 28 | Validation results | Done: six severities, detail, retest, mark as intended, gates | A, L1 | |
| 29 | Search and filters | Done for every fact TRG Prime stores | A, L1 | Filters with no field behind them are not offered (K47), as the brief requires |
| 30 | Preview | Done | L1 | An entry not yet downloaded: — (K49) |
| 31 | Automation verification | **Partly.** Attacks, damage and defences, healing, two conditions, Active Effects, equipment are exercised and observed. Spellcasting, saves, criticals, reactions, areas, durations and player-side execution are not attempted and are reported Untested | A, L1 (43 creatures) | K51, K52 |
| 32 | Sourcebook promotion | Done: status, checklist, export package, proposal; official content never touched | A, L1 | The file download itself not triggered (K61) |
| 33 | Playtesting and feedback | Done | A, L1 | Withdrawal and a Contributor's feedback: A only |
| — | **Stage 4 acceptance** | Passed on one installation, including with the Codex, Eldritch Arts and Fiends & Fables each disabled | L1 | Second installation |
| 34 | Interface and visual design | Done; reviewed by measurement at 1366 x 768; three faults fixed | L1 | K68 |
| 35 | Data protection and safety | Done. Removing the module leaves imported content working | A, L1 | |
| 36 | Testing | Suite, mutation check, 1,000-entry measurement, live regression | A, S, L1 | K66, K67; **all cross-installation tests** |
| 37 | GitHub and release | Prepared: workflow, manifest address, zip builder, changelog. **No release made** | read only | The workflow has never run. Needs authorisation |
| 38 | Documentation | Done: four guides, plus setup, guard and data-format notes | | Not yet followed by Lewi |
| 39 | Workflow files | Kept throughout: `DEVELOPMENT_PROGRESS.md`, `TEST_RESULTS.md`, `KNOWN_ISSUES.md` | | |
| 40 | Final deliverables | Source, zip, manifest, relay, guides, suite, test report, known issues, this audit | | The release itself |
| 41 | **Definition of completion** | **Not met.** It requires two Gamesmasters on separate installations. Everything on one side is built and proven on one PC | — | Lewi-88 invited, set as Contributor, installed; then the acceptance test in the brief |

## What stands between this and 1.0.0
1. Graham invites **Lewi-88** to `trg-shared-library-data` on GitHub and adds him as Contributor in the Contributors area.
2. Lewi installs (zip, or a release) and follows `FRIEND_HANDOUT.md`.
3. The brief's acceptance test is run between the two PCs: publish a creature with custom artwork, weapons, spells and effects; it arrives by itself; it is used in combat; a variant comes back without overwriting the original.
4. Whatever that finds is fixed.
5. Graham authorises the release: merge to `main`, which publishes it.

## Things in the brief deliberately not done, and why
- **Field-by-field validation of creatures, items, spells and feats** (§26): TRG Prime has no typed data model and exposes no rules engine for those fields. Inventing one would be inventing mechanics. They are listed in every report as not checked.
- **Filters without data behind them** (§29): the brief itself says to expose only filters backed by available data.
- **Automatic integration into an official sourcebook** (§32): the brief forbids it. The module produces a package and a proposal.
- **A workflow that maintains the index** (assessment): the App cannot write workflow files, and the atomic commit already keeps the index and entries in step.
