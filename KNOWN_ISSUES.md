# Known issues and limitations

| # | Issue | Status |
|---|---|---|
| K1 | Foundry API calls were unconfirmed until run. | **Closed 24 Dec 2026**: Stage 1 acceptance passed in the Test world. |
| K2 | Relay forwarding and live device sign-in untested. | **Closed 24 Dec 2026**: live sign-in passed through trarisgames.co.uk. |
| K3 | The sign-in is kept in the Gamesmaster's browser storage. Any script running in that browser (another module, a macro) could read it. Mitigation: the App is installed on the data repository alone with contents access only, and tokens last 8 hours. | By design; documented |
| K4 | World settings (repository name, relay address, client ID) reach every connected client, players included. None is secret. | By design |
| K5 | Roles are enforced by the module (0.3.0). Someone writing to the repository without the module is stopped only by the guard workflow, which is written and tested but **not yet installed** in the data repository. | Needs Graham's go-ahead |
| K6 | The wizard's "First contact" step reads the library's manifest and file list only. | **Closed in 0.2.0**: entries are downloaded by the sync engine. |
| K7 | The brief lists Merchants, Archetypes, Runes, Magical Items and Formulas as packs; TRG Prime has no such document types. Those packs hold NPC actors, feats and ordinary item types, sorted by a tag set at publication (Stage 2). | By design |
| K8 | Each world has its own shared compendia; artwork is stored once per PC. A second world on the same PC syncs its own copy of the entries. | By design |
| K9 | The repository name, relay address and client ID are built into the public module so a new Gamesmaster only signs in. None is a secret; the data repository stays private and the App reaches it only for its collaborators. | By design (Graham, 24 Dec) |
| K10 | The GitHub App is set to "Any account" (GitHub allows only the owner to sign in to a user-owned private App). Anyone may authorise it; that grants access to nothing unless they are a collaborator on the data repository. | By design |
| K11 | Stage 2 has been accepted on one installation with one GitHub account acting as both Gamesmasters. The two-PC acceptance in the brief has not been run. | Needs the second Gamesmaster |
| K12 | Ownership is checked by the module; by hand-editing the repository it is prevented only once the guard is installed (K5). | See K5 |
| K13 | Withdrawing an entry. | **Closed in 0.3.0**: archive, restore, deprecate, permanent deletion |
| K14 | Validate Content checks structure, links, artwork and requirements, not the rules. | Stage 4 |
| K15 | A world document's link to its shared entry is a flag on that document. With the module removed the document works unchanged; the flag is inert. | By design |
| K16 | The directory context menu shows Publish / Update / Variant / View and one "Shared Library…" entry that opens the remaining actions, because Foundry clips a menu taller than the window and the core, Fiends & Fables, Echoes of Steel and the Codex already add to it. | By design; kept (Graham, 24 Dec 2026) |
| K17 | With "Synchronise automatically" on, new content is downloaded and then announced; the "New shared content is available" question (View Changes / Synchronise All / Later) appears when automatic download is off, something is held back by a setting, or a combat is running. | Kept as is (Graham, 24 Dec 2026) |
| K18 | Unknown modules' flags are not published. Only `trg-prime` and TRG modules' data travel. | By design |
| K19 | SVG, video and inline (`data:`) pictures are not uploaded as custom artwork; a placeholder is used and the author is told. | By design (untrusted content) |
| K20 | Stage 3 was run live with one GitHub account, which is the administrator. No refusal has been seen in Foundry from a real Contributor or Viewer; refusals are proven by automated tests only. | Needs the second Gamesmaster |
| K21 | Once the guard is installed, a publication made by module 0.2.0 or earlier would be undone (it does not keep the revision it replaces). Every Gamesmaster must be on 0.3.0 or later first. | By design |
| K22 | The guard undoes a whole push, not part of it, and runs after the push (typically within a minute). In that window other Gamesmasters could synchronise the rejected content; their next synchronisation puts it right. | By design (detect and revert, agreed 24 Dec) |
| K23 | Revisions published before 0.3.0 have no stored copy, so they cannot be imported or restored. | By design |
| K24 | An entry's owner, or an editor, can approve their own proposal for that entry. They could update it directly anyway; the history records both names. | By design |
| K25 | "Locally Modified Copy" is decided by comparing the document with the shared entry, leaving out play state. Bookkeeping the system writes on its own (seen: `flags.trg-prime.convictionGranted`) is excluded by name; another such field would show a copy as modified. | Watch for others |
| K26 | Update Local Copy does not remove keys from system data or the prototype token that the library's version lacks (it merges); it does remove stale keys inside flag scopes the entry carries. | By design: an entry published under an older system must not delete newer fields |
| K27 | Favourites and "already told about this proposal" are kept per browser, not per account. | By design |
| K28 | Permanent deletion leaves an entry's artwork in the library, since other entries may use it. Unused artwork is not yet collected. | Later |
| K29 | Proposal files carry the whole proposed entry (about 75 KB for a creature). Each is downloaded once per browser session when the dashboard or the login check reads the library. | Acceptable at this scale |
| K30 | The guard is live in the data repository. An update published by module 0.2.0 or earlier would be undone (it keeps no snapshot of the revision it replaces). | Everyone uses 0.3.0 or later |
| K31 | The guard keeps a record of each refused push in `archive/guard/` and the refused commit stays in the history. One test record exists (25 Dec 2026). GitHub emails the pusher and the owner when a push is undone. | By design |
| K32 | No release exists (`main` is empty on purpose), so the module cannot yet be installed by manifest address. A second Gamesmaster needs either a release or the zip by hand. | Needs Graham's go-ahead to release |
| K33 | A shared scene has no tokens. Creatures are shared as actors and placed by each Gamesmaster. | By design; could carry tokens whose actors are in the library, if wanted |
| K34 | A region behaviour that runs a script or macro, a custom ambient sound file, a video background or tile, and journal links on map notes are not shared with a scene. Each is listed in the publish window. | By design (the first: nothing downloaded may run by itself). Sound and video upload: later, if wanted |
| K35 | A picture over 20 MB is not uploaded (a placeholder is used and the publish window says so). Large maps should be saved as WebP. | Limit unchanged from 0.2.0 |
| K36 | Update Local Copy on a scene removes walls, lights, tiles, drawings, notes and regions the Gamesmaster added that the library's version does not have (as it removes added items from an actor). The preview lists them and a backup is written first. | By design |
| K37 | A script macro's code is shared unchanged and unreviewed by the module. Trust is the library's membership: only invited collaborators can publish, and the importer is told to read the code. | By design |
| K38 | Entries published before a fix on 25 Dec 2026 (the test scene, revisions 1 and 2) store `_stats` on region behaviours and level 0; the next update of each removes them. Test data only. | Test data |
| K39 | Not tried live for scenes and macros: a second installation; Propose, variant, archive, restore, conflict; the comparison window; a scene with tiles, drawings, sounds, several levels or a video; a picture over 20 MB; a chat macro; dragging from the compendium by hand. | Open |

