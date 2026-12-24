# Test results

Kinds of evidence are kept apart: **automated** (Node, against a simulated GitHub and relay), **static**, **simulation**, **Foundry runtime**, **cross-installation**, **pending**.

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

### Cross-installation — NOT RUN
### Pending
- Token renewal after 8 hours, and a revoked authorisation, against the real GitHub (both covered by automated tests only).
- A second Gamesmaster's sign-in from another PC.
- Update of an installed copy with retained content (first possible at 0.2.0).
