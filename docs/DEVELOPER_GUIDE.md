# Developer guide: TRG Prime – Shared Library

Module `trg-shared-library`, Foundry VTT 14, system `trg-prime`. Plain ES modules, no build step, no runtime dependencies. Data formats are in `DATA_FORMAT.md`.

## Principles the code is built round
1. **Three separate things**: the shared entry (GitHub), the shared compendium copy (locked world compendium, written only by synchronisation), the local copy (world document, changed only by an action the Gamesmaster chose, after a backup).
2. **Pure logic apart from Foundry.** Every rule that can be decided from data lives in a file that imports nothing from Foundry and is tested under Node. Files that touch `game`, `ui` or documents are thin.
3. **Downloaded content is data.** Nothing downloaded is evaluated, imported or run. A macro's code is stored as text and only Foundry's own macro execution, started by a person, runs it.
4. **Nothing is overwritten blind.** A commit is made on a known parent and refused by GitHub if the branch has moved; the caller re-reads, re-validates and retries. No force-push anywhere.
5. **The system is not modified.** The module reads TRG Prime's public helpers (`game.trgPrime.modules.helpers`) and the Codex's public API (`game.modules.get("trg-prime-codex").api`) and works without the Codex.

## Files
```
module.json                      manifest
scripts/shared-library.mjs       entry: hooks, settings, menus, the public api, import gate
module/
  constants.mjs                  ids, pack list (23), built-in connection details
  settings.mjs  log.mjs  compat.mjs  ids.mjs
  auth.mjs                       device sign-in through the relay, renewal, pasted token      [pure + fetch]
  github.mjs                     REST client: conditional requests, rate limits, atomic commit [pure + fetch]
  schema.mjs                     manifest and entry validation on arrival                      [pure]
  serialise.mjs                  document → shareable data; what is stripped                   [pure]
  assets.mjs                     picture references, checksums, local paths                    [pure]
  dependencies.mjs               six classes of requirement, classification                    [pure]
  publish.mjs                    Publisher: build, transact, revise, proposals, archive,
                                 contributors, feedback, review; PublishQueue                  [pure]
  sync.mjs                       planSync, SyncEngine, JobLock                                 [pure]
  roles.mjs                      who may do what; judgePush for the guard                      [pure]
  diff.mjs  apply-plan.mjs       comparison, three-way merge, Update Local Copy plan           [pure]
  links.mjs                      state of a local copy against its shared entry                [pure]
  facets.mjs  search.mjs         searchable facts, query, sort, saved searches                 [pure]
  validation.mjs                 judging probes into findings; verdict; gates                  [pure]
  automation.mjs                 judging observations; Verified needs an observation           [pure]
  promotion.mjs                  review status, checklist, export package, proposal            [pure]
  foundry.mjs  library.mjs  packs.mjs  local.mjs      services, compendia, world documents     [Foundry]
  validate-live.mjs  automation-live.mjs               probes and the sandbox                  [Foundry]
  menus.mjs  actions.mjs                               context menus and their actions         [Foundry]
  wizard.mjs  dashboard.mjs  publish-dialog.mjs  merge-window.mjs  preview-window.mjs
  validation-window.mjs  automation-window.mjs  review-window.mjs    ApplicationV2 windows     [Foundry]
templates/*.hbs  styles/shared-library.css  lang/en.json
relay/relay.php                  the sign-in relay (deployed separately; holds no secret)
data-repo-template/              what an empty library starts with, and the guard
tests/                           node:test suites; fakes for GitHub, compendia, artwork
tools/                           build-zip, lint, mutate, perf
```

## Authentication
GitHub App, device flow. The browser cannot call GitHub's device endpoints (no CORS), so `relay.php` forwards exactly two calls (`device/code`, `oauth/access_token`) for one client ID. No client secret exists. Tokens are user-to-server, expire after 8 hours and renew with a refresh token (about six months). They are stored in `localStorage` under `trg-shared-library.auth.v1`: per browser, never a world setting, never logged. `auth.mjs` owns all of it; `github.mjs` asks it for a token per request and calls `onUnauthorised` on a 401.

## Repository layout and atomic writes
See `DATA_FORMAT.md`. Entry files are `<documentType folder>/<pack>/<shared id>.json`; pictures are `assets/<sha256>.<ext>`; `index.json` is a summary of every entry, written in the same commit as the entries it describes.

`Publisher.transact(label, build)` is the only way anything is written:
1. read the branch head and tree (`remote()`),
2. call `build(remote)` to get the files to write, after `#require(remote, action)` has checked the role,
3. create blobs, a tree and a commit on that head, then move the branch **without force**,
4. on `github.conflict` (someone else committed first) start again from 1, up to `MAX_ATTEMPTS`.

So two Gamesmasters publishing at once both succeed, one after the other, and neither loses anything.

## Shared IDs and document mapping
A shared entry's ID is generated at first publication and becomes the `_id` of its compendium document, so `Compendium.world.shared-<pack>.<Type>.<id>` is stable on every installation. Embedded document IDs are kept. References to other shared entries are rewritten to that form on publication. A local copy carries `flags.trg-shared-library.link` `{ id, pack, revision, checksum, … }`; a compendium copy carries `flags.trg-shared-library.entry`.

`serialise.mjs` decides what leaves a world. It removes ownership, folders, sort order, `_stats`, play state (current hit points and resources are restored to maximum), GM-only fields unless asked for, and for scenes the tokens, fog and self-running region behaviours. `schema.mjs` refuses on arrival anything the serialiser would have removed, so a hand-edited file cannot bring it in.

The checksum covers `document` only. `index.json` rows carry the facts search needs (`facets`), the validation verdict and the dependency summary, so browsing needs one file.

## Synchronisation
`planSync(files, local, options)` compares the repository tree (path and blob SHA per entry) with the local index (shared ID → blob SHA) and returns add / update / remove / archived. Nothing is downloaded to find out what changed: a run with no changes costs two requests.

`SyncEngine.run` then fetches each entry blob (up to `READ_AHEAD` on request at once; validated and written one at a time, in order), fetches missing pictures after checking checksum and file signature, classifies dependencies and writes to the compendium through `packs` (which unlocks, writes and re-locks). A failed entry is recorded and skipped; an offline or rate-limit error stops the run with what was done kept. `JobLock` (a world setting with a two-minute lease) stops two Gamesmaster clients in one world running at once.

## Roles and the guard
`roles.mjs` is the single statement of the rules. `can(role, action, context)` is used by the Publisher; `judgePush(before, after, pusher)` judges a whole push and is run by `data-repo-template/.github/scripts/guard.mjs` in GitHub Actions, which reverts a push that breaks a rule and records it under `archive/guard/`. The copy at `data-repo-template/.github/scripts/roles.mjs` must be byte-identical to `module/roles.mjs`; a test fails if it is not. After changing it, the copy in the live library repository has to be updated by hand (the App cannot write under `.github/`).

## TRG Prime integration
TRG Prime has no typed data models: `system` is free-form, so there is no schema to validate against and the module does not pretend otherwise.
- **Validation** (`validate-live.mjs` → `validation.mjs`): builds the document in memory, reads what the system calculates, compares it with what is recorded on the document, checks Active Effect keys against a blank host of the same type, and asks the Codex (`api.templates.analyseSource`) for Design Points and Effective Level. Fields with no engine behind them are listed as not checked.
- **Automation tests** (`automation-live.mjs` → `automation.mjs`): two temporary actors in a sandbox folder, the system's own helpers (`rollWeaponAttack`, `applyTypedDamage`, `healActor`, `applyConditionTags`), dialogs answered with their default button, cards sent to the Gamesmaster only, everything deleted in `finally`. `verified()` throws without an observation.

## Extending content support
To share a new kind of document:
1. `constants.mjs`: add the pack (key, label, document type, folder).
2. `schema.mjs`: add the document type; decide what must be refused on arrival.
3. `serialise.mjs`: add its cleaner (what is world state, what is private).
4. `assets.mjs`: list where it holds pictures. `apply-plan.mjs`: which fields Update Local Copy may change and which never.
5. `roles.mjs`: add the folder to `PATHS`, copy the file to the template, update the live guard.
6. `facets.mjs` only if the document stores facts worth filtering on.
7. Tests: a serialise test, a round trip in `publish-sync.test.mjs`, and a mutation in `tools/mutate.mjs` for each new rule.

Scenes and macros (0.4.0) were added exactly this way and are the worked example.

## Migrations
`SCHEMA_VERSION` (`schema.mjs`) is 1. A module refuses to write to a library with a higher version and refuses an entry with a higher version, with a message to update. Additions so far (validation record, facets, feedback, reviews) are extra fields and extra folders that older modules ignore. A breaking change would raise the version and add a migration run by an Administrator in one commit. World-side settings are migrated in `scripts/shared-library.mjs` by module version.

## Tests and tools
| Command | What |
|---|---|
| `npm test` | 136 tests under Node; no Foundry, no network |
| `npm run lint` | undefined names (this caught a real bug once) |
| `TRGSL_FAST=1 node tools/mutate.mjs` | breaks one rule at a time in a scratch copy; every one must be caught. About 11 minutes. Never `import` this file: it starts a run |
| `node --expose-gc tools/perf.mjs 1000` | timings with synthetic entries against the in-memory GitHub |
| `node tools/build-zip.mjs` | the installable zip: runtime files only |

Live checks are made in a Test world and recorded in `TEST_RESULTS.md`, each marked as automated, simulated, live on one installation, or not done.

## Release
`.github/workflows/release.yml` runs on a push to `main`: checks that `module.json`'s `download` names its own version, skips if that release exists, runs the tests, builds the zip and creates release `v<version>`. `manifest` points at `main/module.json`, so Foundry sees an update as soon as `main` moves. Development stays on branches for that reason.

## ApplicationV2 notes learnt the hard way
- `data-action="tab"` belongs to the framework. Use another action name.
- A window that loads data in `_preFirstRender` can finish loading before the first render does; re-render in `_onFirstRender`.
- `requestAnimationFrame` does not fire in a background tab. Use a timer to coalesce renders.
- `foundry.utils` is frozen; it cannot be stubbed in a live test.
- Applying an Active Effect creates its key path on the actor, so test keys against a blank actor, not the one carrying the effect.
