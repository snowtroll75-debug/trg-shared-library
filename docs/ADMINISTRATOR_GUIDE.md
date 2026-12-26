# Administrator guide: TRG Prime – Shared Library

For the person who owns the library. First-time creation of the repositories, the GitHub App and the relay is in `ADMIN_SETUP_SIGN_IN.md`; the guard workflow is in `GUARD_SETUP.md`. This guide covers running it.

## The parts
| Part | Where | Holds |
|---|---|---|
| The module | `snowtroll75-debug/trg-shared-library` (public) | Software only. No shared content, no credentials |
| The library | `snowtroll75-debug/trg-shared-library-data` (private) | Every shared entry, picture, revision, proposal, feedback and review record |
| The GitHub App | Your GitHub account → Developer settings | Permission to read and write Contents of the library repository only. No secret is used |
| The relay | `https://trarisgames.co.uk/shared-library/relay.php` | Nothing. It passes two sign-in calls to GitHub |
| The guard | `.github/` in the library repository | Checks every push against the role rules and undoes one that breaks them |

A push to `main` of the **module** repository publishes a release. Keep work on branches until you mean to release.

## Installation
- **From a release:** Foundry setup → Add-on Modules → Install Module → Manifest URL `https://raw.githubusercontent.com/snowtroll75-debug/trg-shared-library/main/module.json`.
- **From a zip (before a release):** unzip into `Data/modules/` so that `Data/modules/trg-shared-library/module.json` exists.

Enable it in a world, then Settings → **Shared Library** runs the wizard. The connection details are built in; sign in with GitHub when asked. The first administrator is whoever initialises an empty library, and is recorded in its `manifest.json`.

## Authentication
- Each Gamesmaster signs in with their own GitHub account by typing a short code on github.com. Nobody types a password into Foundry, and the module never sees one.
- The sign-in is kept in that browser's local storage on that PC. It is not a world setting, is not sent to players and is never written to a log. It renews itself; after about six months unused it must be done again.
- A pasted fine-grained token is accepted as a fallback on the wizard's Sign in step, for a world whose relay address and client ID are left empty. Limit the token to the library repository, Contents read and write.

## Contributors and permissions
Two things are needed for someone to take part, and they are separate:

1. **GitHub access.** Library repository → Settings → Collaborators → Add people. Without this they cannot read the library at all. Only you can do this; the module cannot invite anyone.
2. **A role in the library.** Central window → **Contributors** → add their GitHub username and choose a role.

| Role | May |
|---|---|
| Viewer | Receive everything. Publish nothing |
| Contributor | Publish, and update their own entries. Propose changes to others'. Record feedback |
| Editor | Also update, archive and approve proposals for anyone's entries |
| Administrator | Also manage people, review status and promotion, and permanent deletion |

A collaborator with no role is a Viewer. The module refuses what a role may not do; the guard refuses the same things for anyone who changes the repository some other way. Every Gamesmaster must run module 0.3.0 or later once the guard is installed, and 0.8.0 or later to record feedback.

**Withdrawing access:** remove the collaborator on GitHub. Their sign-in stops working for the library at once. What they already downloaded stays on their PC. Their entries stay in the library under their name; an Editor or Administrator can update or archive them. (Handing an entry to a new owner is in the code but has no button yet: `KNOWN_ISSUES.md` K63.)

## Backups
- **The library** is a git repository: every change is a commit, and nothing is ever force-pushed. Replaced revisions are also kept as files under `archive/revisions/`, archived entries under `archive/entries/`. For an independent backup, clone the repository (or download it as a zip from github.com) now and then.
- **A local copy** is backed up automatically whenever **Update Local Copy** changes it: a JSON file under `Data/trg-shared-library/backups/`. If the backup cannot be written, the document is not changed.
- **Pictures** downloaded from the library are in `Data/trg-shared-library/assets/`, outside the module's folder, so a module update or removal does not delete them.
- **Your worlds** are not backed up by this module. Use Foundry's own backups. Do not put an active Foundry data folder in OneDrive or Dropbox, and never copy a world's database while Foundry is running.

## Recovery
| Problem | Do |
|---|---|
| An entry was changed wrongly | Its **Version History** → restore the earlier revision. It becomes a new revision; nothing is erased |
| An entry was archived by mistake | Central window → Browse Library, status Archived → **Restore from the archive** |
| An entry was deleted permanently | Recover the file from the repository's git history on github.com (History on the file's old path) |
| The Shared compendia look wrong | Central window → Diagnostics → **Download everything again**. This rebuilds them from the library. World documents are not touched |
| A local copy was updated and should not have been | Import the backup JSON from `Data/trg-shared-library/backups/` (its `document` field is the full document) |
| A push was undone by the guard | `archive/guard/` in the library holds a record of what was refused and why |
| The relay is down | Signed-in Gamesmasters carry on until their sign-in needs renewing. Restore `relay.php` on the web space |
| GitHub is unreachable | Nothing to do. Downloaded content works; publications queue |

## Updates
- **With a release:** Foundry's Update button. Settings, the Shared compendia, downloaded pictures and backups are kept: none of them lives in the module folder.
- **From a zip:** close Foundry, replace the `trg-shared-library` folder in `Data/modules/`, start Foundry.
- Release notes are in `CHANGELOG.md`. If a version changes the library's format, the module says so before it writes anything, and older modules refuse to write rather than damage newer data.
- After updating the module, compare `data-repo-template/.github/scripts/roles.mjs` with the copy in the library repository. If they differ, copy the three guard files across again (`GUARD_SETUP.md`). The App cannot write workflow files, so this is done by hand.

## Review, feedback and promotion to a sourcebook
Central window → **Review and Feedback**. For each entry you set a review status (Shared, Under Review, Playtesting, Approved, Sourcebook Candidate, Official) and a destination, read the feedback, and mark it reviewed. The sourcebook review checklist reads the entry as it stands and marks each line OK, To decide or Blocked. **Generate export package** downloads a JSON package and a written integration proposal.

The module never changes an official module, compendium or repository. Integration is done by hand, under separate authorisation.

## Troubleshooting
Central window → **Diagnostics** shows the connection steps one by one, versions, the last synchronisation and its request count, and a report to copy. The report contains no credentials.

| Symptom | Likely cause |
|---|---|
| "Not found" at the connection test | The person is not a collaborator, the invitation is not accepted, or the App is not installed on the library repository |
| Sign-in shows a code but never completes | The relay address is wrong or the relay is not reachable over HTTPS. Opening it in a browser should show `{"error":"method_not_allowed"}` |
| A friend cannot authorise the App | The App is set to "Only on this account". It must be "Any account" (`ADMIN_SETUP_SIGN_IN.md`, step 2.8) |
| Publishing says someone else is synchronising | Another Gamesmaster client in the same world holds the lock. It frees itself after two minutes if that client has gone |
| "Rate limited" | More than 5,000 requests in an hour. It waits and resumes |
| An entry was published and then vanished | The guard undid the push. See `archive/guard/` |
| The version shown in Foundry is old after replacing files | Foundry reads a module's version when it starts. Restart Foundry |
