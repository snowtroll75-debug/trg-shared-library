# Test results

Kinds of evidence are kept apart: **automated** (Node, against a simulated GitHub and relay), **static**, **simulation**, **Foundry runtime**, **cross-installation**, **pending**.

## Stage 1 — 24 December 2026, module 0.1.0 (unreleased)

### Automated (run: `npm test`) — 33 of 33 pass
| Area | Tests | What is covered |
|---|---|---|
| Sign-in (`tests/auth.test.mjs`) | 10 | device flow pending / slow_down / declined / expired / cancelled / unused code; relay unconfigured, down, wrong client; token fresh, renewed, stored; two renewals at once use the refresh token once; dead refresh token signs out; pasted-token shapes; sign-out and invalidate; a session description never carries a token |
| GitHub client (`tests/github.test.mjs`) | 13 | connection test (private + write, empty repository, public refused, read-only Viewer); revoked token; signed out makes no call; offline; conditional tree request (304); missing and invalid JSON; rate limit wait and give-up; bounded retries; multi-file commit with removal; **two Gamesmasters publishing from the same head: second refused, first intact, retry succeeds**; read-only account cannot commit |
| Foundation (`tests/foundation.test.mjs`) | 10 | pack table against the brief and the system's real item types; pack planning (no duplicates, wrong type left alone); compatibility; sourcebook detection by real ID; setting defaults per the brief; players see no GM client settings; wizard field checks; credential masking in logs, errors and diagnostics; no dynamic code, tokens handled in one file only; manifest |

### Mutation check (run: `node tools/mutate.mjs`) — 16 of 16 caught
Each mutation breaks one rule in a scratch copy (force-push allowed, public repository accepted, token leaked in the session description, tokens unmasked, auto-publish on by default, and so on) and the suite must fail.

### Relay (PHP 8.3 built-in server, local) — 8 of 8 as expected
`php -l` clean. GET 405; preflight 204 with CORS header; unknown action 400; bad JSON 400; wrong client 403; unsupported grant 400; missing device code 400; unconfigured 500.

### Static
`node --check` on every module file; every text key used in code and template exists in `lang/en.json`.

### Foundry runtime — NOT RUN
### Cross-installation — NOT RUN
### Pending
- Stage 1 acceptance in the Test world: installation, error-free launch, core unaffected, packs, persistent settings, player restrictions, offline cache access.
- Live device sign-in and the relay's forwarding (needs the GitHub App and the uploaded relay).
- Connection test against the real private repository.
