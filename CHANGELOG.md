# Changelog

## 0.1.0 (Stage 1 complete and accepted in the Test world; not released)
- Module foundation for Foundry VTT 14 and TRG Prime 3.721.42 or later: settings, localisation, logging with credential masking, version checks, world-data migration, Gamesmaster-only start-up.
- Sign-in with a GitHub App's device flow through a relay that holds no secret; a pasted token as the fallback. Expiry, renewal, revocation and sign-out handled.
- GitHub client for one repository: conditional requests, rate-limit handling, bounded retries, and atomic multi-file commits that refuse to overwrite a branch that has moved.
- Setup wizard (ten steps) and connection test in plain English.
- 21 shared world compendia in one folder, locked and hidden from players; missing ones are created, nothing is duplicated.
- Sign-in relay (`relay/relay.php`).
- The shared library's public connection details are built in, so an additional Gamesmaster only signs in.
- Fixed in live testing: the Settings-tab button did not appear; a stale message stayed on the Sign-in step.
