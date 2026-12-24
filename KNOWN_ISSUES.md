# Known issues and limitations

| # | Issue | Status |
|---|---|---|
| K1 | Foundry API calls were unconfirmed until run. | **Closed 24 Dec 2026**: Stage 1 acceptance passed in the Test world. |
| K2 | Relay forwarding and live device sign-in untested. | **Closed 24 Dec 2026**: live sign-in passed through trarisgames.co.uk. |
| K3 | The sign-in is kept in the Gamesmaster's browser storage. Any script running in that browser (another module, a macro) could read it. Mitigation: the App is installed on the data repository alone with contents access only, and tokens last 8 hours. | By design; documented |
| K4 | World settings (repository name, relay address, client ID) reach every connected client, players included. None is secret. | By design |
| K5 | Roles are not enforced yet (Stage 3). In a private repository on a personal free account every collaborator can write; the agreed approach is a guard workflow that reverts what the roles file does not allow. | Stage 3 |
| K6 | The wizard's "First contact" step reads the library's manifest and file list only. | **Closed in 0.2.0**: entries are downloaded by the sync engine. |
| K7 | The brief lists Merchants, Archetypes, Runes, Magical Items and Formulas as packs; TRG Prime has no such document types. Those packs hold NPC actors, feats and ordinary item types, sorted by a tag set at publication (Stage 2). | By design |
| K8 | Each world has its own shared compendia; artwork is stored once per PC. A second world on the same PC syncs its own copy of the entries. | By design |
| K9 | The repository name, relay address and client ID are built into the public module so a new Gamesmaster only signs in. None is a secret; the data repository stays private and the App reaches it only for its collaborators. | By design (Graham, 24 Dec) |
| K10 | The GitHub App is set to "Any account" (GitHub allows only the owner to sign in to a user-owned private App). Anyone may authorise it; that grants access to nothing unless they are a collaborator on the data repository. | By design |
| K11 | Stage 2 has been accepted on one installation with one GitHub account acting as both Gamesmasters. The two-PC acceptance in the brief has not been run. | Needs the second Gamesmaster |
| K12 | Only an entry's owner can update it (anyone else is offered a variant). This is checked by the module; a collaborator editing the repository by hand is not prevented until the Stage 3 guard. | Stage 3 |
| K13 | An entry cannot yet be withdrawn from the library from inside Foundry. Deleting its file on GitHub makes it "archived" in every world (kept locally unless "Delete locally" is on). | Stage 3 |
| K14 | Validate Content checks structure, links, artwork and requirements, not the rules. | Stage 4 |
| K15 | A world document's link to its shared entry is a flag on that document. With the module removed the document works unchanged; the flag is inert. | By design |
| K16 | The directory context menu shows Publish / Update / Variant / View and one "Shared Library…" entry that opens the remaining actions, because Foundry clips a menu taller than the window and the core, Fiends & Fables, Echoes of Steel and the Codex already add to it. | By design; say if all nine should be listed directly |
| K17 | With "Synchronise automatically" on, new content is downloaded and then announced; the "New shared content is available" question (View Changes / Synchronise All / Later) appears when automatic download is off, something is held back by a setting, or a combat is running. | Interpretation of the brief; say if it should always ask |
| K18 | Unknown modules' flags are not published. Only `trg-prime` and TRG modules' data travel. | By design |
| K19 | SVG, video and inline (`data:`) pictures are not uploaded as custom artwork; a placeholder is used and the author is told. | By design (untrusted content) |
