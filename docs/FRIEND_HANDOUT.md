# Joining my TRG Prime Shared Library

Lewi, this takes about ten minutes. It is written for module 0.9.

The Shared Library lets the two of us pass creatures, characters, items, spells, journals, tables, scenes and macros between our campaigns. Everything we share lives in one private place on GitHub that only you and I can open. You need your free GitHub account (**Lewi-88**) and nothing else from GitHub: no programs, no commands.

## 1. Accept my invitation
I will invite **Lewi-88** to a repository of mine called `trg-shared-library-data`. GitHub emails you. Open the email and choose **Accept invitation**. (No email? While signed in to GitHub, open `https://github.com/snowtroll75-debug/trg-shared-library-data/invitations`.) The invitation lapses after seven days, so tell me if it does and I will send another.

## 2. Check your Foundry
You need Foundry VTT version 14 and the TRG Prime system, which you already use. Have the same sourcebook modules switched on that my creatures use (Fiends & Fables and so on); if one is missing, the library tells you which.

## 3. Install the module
1. On Foundry's setup screen (before you open a world) choose **Add-on Modules** → **Install Module**.
2. Paste this into the **Manifest URL** box at the bottom and choose **Install**:

`https://raw.githubusercontent.com/snowtroll75-debug/trg-shared-library/main/module.json`

It is the same way you installed my other modules. When I publish an update, Foundry's **Update** button fetches it; nothing you have downloaded or imported is lost.

## 4. Turn it on
Open your world as Gamesmaster → **Settings** tab → **Manage Modules** → tick **TRG Prime – Shared Library** → **Save Module Settings**. The world reloads.

## 5. Connect
**Settings** tab → **Shared Library**. A wizard opens and walks you through ten short steps.

On the **Repository** step I have already filled everything in. Leave it as it is and go on.

## 6. Sign in
1. On the **Sign in** step choose **Sign in with GitHub**. The wizard shows a short code and a link.
2. Open the link, sign in to GitHub there if asked, type the code, choose **Authorize**.
3. Go back to Foundry. It carries on by itself and shows **Signed in as Lewi-88**.

You never type your GitHub password into Foundry, and I never see it. The sign-in is kept in that browser on that computer only, and lasts for months.

## 7. Finish
Carry on through the wizard and let it synchronise at the end. New compendia whose names start with **Shared** appear in the Compendium tab. They are locked: you take things out of them, and only the library puts things in. Your players cannot see any of this.

## Downloading: using something of mine
- Drag it from a Shared compendium into your world or straight onto a scene. Or right-click it → **Import Local Copy**.
- New things arrive by themselves: when you open your world, every 15 minutes, or when you press **Synchronise All** in Settings → Shared Library. A notice tells you what came. No restart.
- To look before you take: Settings → **Shared Library** → **Browse Library** → the eye icon.

## Publishing: sharing something of yours with me
1. Right-click it in your Actors, Items, Journal, Roll Tables, Scenes or Macros list → **Publish to Shared Library**. For an item on a sheet, right-click its row there instead.
2. Check the preview. Your own pictures go with it automatically.
3. Write a line saying what it is → **Publish**.

My Foundry picks it up by itself.

- **Change something you shared:** edit your copy, then right-click → **Update Shared Entry**.
- **Make your own version of something of mine:** import it, change it, then right-click → **Publish as Variant**. My original stays exactly as it was.
- **Suggest a fix to something of mine:** right-click → **Shared Library…** → **Propose Update**. I approve or decline it.

## What it will never do
- Change anything in your campaign without you choosing it. When I update something you imported, your copy stays as it is until you choose **Update Local Copy**, which shows what will change first, saves a backup and keeps your creature's current hit points.
- Let you overwrite my work by accident, or me yours.
- Show anything to your players.

## If something goes wrong
- **"Not found" when connecting:** my invitation is not accepted yet (step 1).
- **The code expired:** choose **Sign in with GitHub** again for a new one.
- **You can see the library but cannot publish:** I have not yet set you as Contributor. Tell me.
- **It says Offline:** carry on; everything already downloaded works, and it retries by itself.
- **Something needs a sourcebook you have not switched on:** it is listed under **Dependencies** in the Shared Library window, with the name of what is missing.
- **Anything else:** Settings → Shared Library → **Diagnostics** → copy the report and send it to me. It contains no passwords or sign-in details.

There is more in the Gamesmaster guide inside the module's `docs` folder, but you do not need it to start.

Graham
