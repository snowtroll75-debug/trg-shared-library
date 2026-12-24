# Known issues and limitations

| # | Issue | Status |
|---|---|---|
| K1 | Nothing in this module has yet run inside Foundry. Every Foundry API call (ApplicationV2 wizard, `createCompendium`, `pack.configure`, `pack.setFolder`, compendium folders, the Settings-tab button) is written from calls that work in the installed Codex and Vhalendar modules, and is unconfirmed until the Test-world pass. | Open: Stage 1 live test |
| K2 | The relay's forwarding to GitHub and the whole live device sign-in are untested: they need the registered GitHub App. Its refusal paths are tested. | Open: needs the App |
| K3 | The sign-in is kept in the Gamesmaster's browser storage. Any script running in that browser (another module, a macro) could read it. Mitigation: the App is installed on the data repository alone with contents access only, and tokens last 8 hours. | By design; documented |
| K4 | World settings (repository name, relay address, client ID) reach every connected client, players included. None is secret. | By design |
| K5 | Roles are not enforced yet (Stage 3). In a private repository on a personal free account every collaborator can write; the agreed approach is a guard workflow that reverts what the roles file does not allow. | Stage 3 |
| K6 | The wizard's "First contact" step reads the library's manifest and file list only. Downloading entries is the Stage 2 sync engine. | Stage 2 |
| K7 | The brief lists Merchants, Archetypes, Runes, Magical Items and Formulas as packs; TRG Prime has no such document types. Those packs hold NPC actors, feats and ordinary item types, sorted by a tag set at publication (Stage 2). | By design |
| K8 | Each world has its own shared compendia; artwork is stored once per PC. A second world on the same PC syncs its own copy of the entries. | By design |
