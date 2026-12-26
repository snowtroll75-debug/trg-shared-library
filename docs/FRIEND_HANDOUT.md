# Joining the TRG Prime Shared Library (for Lewi)

About ten minutes. Module 0.8.x. *Step 3 has two versions: use the first until Graham tells you a release exists.*

The Shared Library lets you and Graham pass creatures, characters, items, spells, journals, tables, scenes and macros between your two campaigns. Everything shared lives in one private place on GitHub that only the two of you can open. You need your free GitHub account (**Lewi-88**) and nothing else from GitHub: no programs, no commands.

## 1. Accept Graham's invitation
Graham invites **Lewi-88** to a repository called `trg-shared-library-data`. GitHub emails you. Open the email and choose **Accept invitation**. (No email? While signed in to GitHub, open `https://github.com/snowtroll75-debug/trg-shared-library-data/invitations`.) The invitation lapses after seven days.

## 2. Check your Foundry
Foundry VTT version 14 and the TRG Prime system, which you already use. Have the same sourcebook modules switched on that Graham's creatures use (Fiends & Fables and so on); if one is missing, the library tells you which.

## 3. Install the module
**Until a release exists:** Graham sends you `trg-shared-library.zip`.
1. Close Foundry.
2. Find your Foundry user data folder (Foundry's setup screen shows it under **Configuration** → **User Data Path**).
3. Unzip the file into `Data/modules/` inside it. You should end up with `Data/modules/trg-shared-library/module.json`. If you have `trg-shared-library/trg-shared-library/module.json`, move the inner folder up one level.
4. Start Foundry.

**Once released:** Foundry setup screen → **Add-on Modules** → **Install Module** → paste this into **Manifest URL** → **Install**:

`https://raw.githubusercontent.com/snowtroll75-debug/trg-shared-library/main/module.json`

## 4. Turn it on
Open your world as Gamesmaster → **Settings** tab → **Manage Modules** → tick **TRG Prime – Shared Library** → **Save Module Settings**. The world reloads.

## 5. Connect
**Settings** tab → **Shared Library**. A wizard opens and walks you through ten short steps.

On the **Repository** step everything is already filled in. Leave it as it is and go on.

## 6. Sign in
1. On the **Sign in** step choose **Sign in with GitHub**. The wizard shows a short code and a link.
2. Open the link, sign in to GitHub there if asked, type the code, choose **Authorize**.
3. Go back to Foundry. It carries on by itself and shows **Signed in as Lewi-88**.

You never type your GitHub password into Foundry. The sign-in is kept in that browser on that computer only, and lasts for months.

## 7. Finish
Carry on through the wizard and let it synchronise at the end. New compendia whose names start with **Shared** appear in the Compendium tab. They are locked: you take things out of them, and only the library puts things in. Your players cannot see any of this.

## Downloading: using something of Graham's
- Drag it from a Shared compendium into your world or straight onto a scene. Or right-click it → **Import Local Copy**.
- New things arrive by themselves: when you open your world, every 15 minutes, or when you press **Synchronise All** in Settings → Shared Library. A notice tells you what came. No restart.
- To look before you take: Settings → **Shared Library** → **Browse Library** → the eye icon.

## Publishing: sharing something of yours
1. Right-click it in your Actors, Items, Journal, Roll Tables, Scenes or Macros list → **Publish to Shared Library**.
2. Check the preview. Your own pictures go with it automatically.
3. Write a line saying what it is → **Publish**.

Graham's Foundry picks it up by itself.

- **Change something you shared:** edit your copy, then right-click → **Update Shared Entry**.
- **Make your own version of something of Graham's:** import it, change it, then right-click → **Publish as Variant**. His original stays exactly as it was.
- **Suggest a fix to something of Graham's:** right-click → **Shared Library…** → **Propose Update**. He approves or declines.

## What it will never do
- Change anything in your campaign without you choosing it. When Graham updates something you imported, your copy stays as it is until you choose **Update Local Copy**, which shows what will change first, saves a backup and keeps your creature's current hit points.
- Let you overwrite Graham's work by accident, or him yours.
- Show anything to your players.

## If something goes wrong
- **"Not found" when connecting:** the invitation is not accepted yet (step 1).
- **The code expired:** choose **Sign in with GitHub** again for a new one.
- **You can see the library but cannot publish:** Graham has not yet set you as Contributor. Tell him.
- **It says Offline:** carry on; everything already downloaded works, and it retries by itself.
- **Something needs a sourcebook you have not switched on:** it is listed under **Dependencies** in the Shared Library window, with the name of what is missing.
- **Anything else:** Settings → Shared Library → **Diagnostics** → copy the report and send it to Graham. It contains no passwords or sign-in details.

There is more in the Gamesmaster guide, but you do not need it to start.
