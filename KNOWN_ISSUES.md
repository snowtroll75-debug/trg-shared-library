# Known issues and limitations

| # | Issue | Status |
|---|---|---|
| K1 | Foundry API calls were unconfirmed until run. | **Closed 24 Dec 2026**: Stage 1 acceptance passed in the Test world. |
| K2 | Relay forwarding and live device sign-in untested. | **Closed 24 Dec 2026**: live sign-in passed through trarisgames.co.uk. |
| K3 | The sign-in is kept in the Gamesmaster's browser storage. Any script running in that browser (another module, a macro) could read it. Mitigation: the App is installed on the data repository alone with contents access only, and tokens last 8 hours. | By design; documented |
| K4 | World settings (repository name, relay address, client ID) reach every connected client, players included. None is secret. | By design |
| K5 | Roles are not enforced yet (Stage 3). In a private repository on a personal free account every collaborator can write; the agreed approach is a guard workflow that reverts what the roles file does not allow. | Stage 3 |
| K6 | The wizard's "First contact" step reads the library's manifest and file list only. Downloading entries is the Stage 2 sync engine. | Stage 2 |
| K7 | The brief lists Merchants, Archetypes, Runes, Magical Items and Formulas as packs; TRG Prime has no such document types. Those packs hold NPC actors, feats and ordinary item types, sorted by a tag set at publication (Stage 2). | By design |
| K8 | Each world has its own shared compendia; artwork is stored once per PC. A second world on the same PC syncs its own copy of the entries. | By design |
| K9 | The repository name, relay address and client ID are built into the public module so a new Gamesmaster only signs in. None is a secret; the data repository stays private and the App reaches it only for its collaborators. | By design (Graham, 24 Dec) |
| K10 | The GitHub App is set to "Any account" (GitHub allows only the owner to sign in to a user-owned private App). Anyone may authorise it; that grants access to nothing unless they are a collaborator on the data repository. | By design |
