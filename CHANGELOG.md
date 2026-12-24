# Changelog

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
