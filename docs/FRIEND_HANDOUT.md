# Joining the TRG Prime Shared Library (for Lewi)

**Draft, 25 Dec 2026, module 0.3.0.** Step 3 changes once a release is published. About ten minutes.

The Shared Library lets you and Graham pass creatures, characters, items, journals and tables between your two campaigns. Everything shared lives in one private place on GitHub that only the two of you can open. You need a free GitHub account (you have one: **Lewi-88**) and nothing else from GitHub: no programs, no commands.

## 1. Accept Graham's invitation
Graham invites **Lewi-88** to a repository called `trg-shared-library-data`. GitHub emails you. Open the email and choose **Accept invitation**. (No email? While signed in to GitHub, open `https://github.com/snowtroll75-debug/trg-shared-library-data/invitations`.) The invitation lapses after seven days.

## 2. Check your Foundry
You need Foundry VTT version 14 and the TRG Prime system, which you already use.

## 3. Install the module
*Until a release exists:* Graham sends you `trg-shared-library.zip`. Close Foundry. Unzip it into your Foundry user data folder under `Data/modules/`, so that you end up with `Data/modules/trg-shared-library/module.json`. Start Foundry.

*Once released:* Foundry setup screen → **Add-on Modules** → **Install Module** → paste the manifest address Graham gives you → **Install**.

## 4. Turn it on
Open your world as Gamesmaster → **Settings** tab → **Manage Modules** → tick **TRG Prime – Shared Library** → **Save Module Settings**. The world reloads.

## 5. Connect
**Settings** tab → **Shared Library**. A wizard opens. Type these exactly:

| Asked for | Type |
|---|---|
| Repository owner | `snowtroll75-debug` |
| Repository name | `trg-shared-library-data` |
| Branch | `main` |
| Relay address | `https://trarisgames.co.uk/shared-library/relay.php` |
| Client ID | `Iv23liZvObyqRGLGSAzj` |

None of these is a password or a secret.

## 6. Sign in
1. Choose **Sign in with GitHub**. The wizard shows a short code and a link.
2. Open the link, sign in to GitHub there if asked, type the code, choose **Authorize**.
3. Go back to Foundry. It carries on by itself and shows **Signed in as Lewi-88**.

You never type your GitHub password into Foundry. The sign-in is kept in that browser on that computer only.

## 7. Get the library
Finish the wizard and let it synchronise. New compendia whose names start with **Shared** appear in the Compendium tab. They are locked: drag things out of them into your world to use them. Your players cannot see any of this.

## Using it
- **Use something of Graham's:** drag it from a Shared compendium into your world, or right-click it → **Import Local Copy**.
- **Share something of yours:** right-click it in your Actors, Items, Journal or Tables list → **Publish to Shared Library**. Check the preview, write a line saying what it is, **Publish**.
- **Change something you shared:** edit your own copy, then right-click → **Update Shared Entry**.
- **Improve something of Graham's:** right-click → **Shared Library…** → **Propose Update**. He sees it and approves or declines. You cannot overwrite his work by accident, and he cannot overwrite yours.
- **Everything else** (history, what has changed, favourites): **Settings** tab → **Shared Library**.

Your own campaign is never changed without you choosing it. When Graham updates something you imported, your copy stays as it is until you choose **Update Local Copy**, which shows you what will change first and keeps your creature's current hit points and other play state.

## If something goes wrong
- **"Not found" when connecting:** the invitation is not accepted yet (step 1), or a value in step 5 has a typo.
- **The code expired:** choose **Sign in with GitHub** again for a new one.
- **You can see the library but cannot publish:** Graham has not yet set you as Contributor. Tell him.
- **Anything else:** Settings → Shared Library → **Diagnostics** → copy the report and send it to Graham. It contains no passwords or sign-in details.
