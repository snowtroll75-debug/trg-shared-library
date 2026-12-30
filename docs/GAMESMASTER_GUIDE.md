# Gamesmaster guide: TRG Prime – Shared Library

For a Gamesmaster who is already connected. To get connected, see `FRIEND_HANDOUT.md` (joining) or `ADMINISTRATOR_GUIDE.md` (setting the library up).

## What it is
One private library on GitHub that every authorised Gamesmaster can read. Each Foundry installation keeps its own copy of it in locked compendia whose names start with **Shared**. Players never see the library, its controls or its compendia.

Three things stay separate, and the module never blurs them:

| Thing | Where it lives | Who changes it |
|---|---|---|
| The **shared entry** | The library on GitHub | Its owner, an Editor or an Administrator, by publishing |
| The **shared compendium copy** | Your world's Shared compendia | Synchronisation only |
| Your **local copy** | Your world's Actors, Items and so on | Only you, when you choose to |

Nothing in your campaign changes because someone else published something.

## Opening it
**Settings** tab → **Shared Library**. This is the central window; everything below can also be reached from it.

## Publishing
1. Right-click a document in the Actors, Items, Journal, Roll Tables, Scenes or Macros list → **Publish to Shared Library**. (A sheet's title bar has a **Shared Library** button too.)
2. The publishing window shows what will be sent: the document, its embedded items and effects, the pictures, what it depends on, and any warnings. Tick or untick what to include. GM notes are off unless you tick them.
3. Write a line saying what it is. Add tags if you want it found by them.
4. **Publish**. Or **Save Draft** to keep your choices for later.

Before it is sent, the document is checked (see Validation). An error stops publication until you have looked at it.

- **An item on a character's or creature's sheet:** right-click its row → **Publish to Shared Library**, or open the item and use the title bar's **Shared Library** button. It is shared as new: one of it, unused and fully charged.
- **A whole folder:** right-click the folder → **Publish Folder to Shared Library**.
- **Player characters** go to Shared PCs. If you built an NPC on a character sheet, change the category to NPCs in the publishing window.
- **Offline:** the publication is queued and sent when the connection returns. It is checked again before it is sent.
- **What is never sent:** current hit points and other play state (the entry is published fully restored), ownership, your world's folders, and anything about your players.
- **Scenes** go without their tokens, fog or anything that runs by itself. **Macros** go with their code untouched and a warning to whoever imports them: read a script macro before you run it.

### Sharing artwork
Pictures you added yourself (portrait, token, item icons, pictures in a journal) are uploaded with the entry and downloaded to the other Gamesmaster's PC. A picture that belongs to a sourcebook is not uploaded: the entry points to it, and the other Gamesmaster's own copy of the sourcebook supplies it. The same picture used by ten entries is stored once.

## Receiving
Synchronisation runs when you join as Gamesmaster, every 15 minutes while you are connected, and when you press **Synchronise All** in the central window. New and updated entries arrive in the Shared compendia with a notice saying what came. No restart is needed.

To use something: drag it from a Shared compendium into your world or onto a scene, or right-click it → **Import Local Copy**. The copy is yours and independent.

## Updating
- **Your own entry:** change your local copy, then right-click → **Update Shared Entry**. The previous revision is kept in the library's history.
- **Someone else's entry:** right-click → **Shared Library…** → **Propose Update**. The owner, an Editor or an Administrator approves or declines it. You cannot overwrite someone else's work by accident.
- **When a shared entry you imported changes:** your local copy is listed under **Updates** and is not touched. Right-click → **Update Local Copy** shows every change first. It saves a backup, keeps the copy's current hit points and other play state, and changes nothing else in the world.

## Variants
Right-click → **Publish as Variant** publishes your changed version as a new entry linked to the original. The original is not altered and both stay in the library.

## Conflicts
If you and someone else both changed the same entry, publishing stops and a comparison opens with three columns: the version you both started from, the library's version and yours. For each difference choose which to keep, or choose **Keep Remote Version** or **Retain Local Changes** for the whole entry. Nothing is overwritten without that choice.

## Finding things
**Browse Library** searches names, descriptions, tags, traits and authors. Every word you type must match. Filters combine: category, kind, status, author, source, tag, requirement, validation result, dates, favourites, and for creatures, items, spells and feats the facts those documents really store (Effective Level, traits, damage type, tradition and so on). A filter appears only when some entry has a value for it. **Save search** keeps a combination under a name.

The eye icon opens a **preview** of an entry without importing it: statistics, attacks, spells, abilities, requirements, validation result and history. From the preview you can import, compare, favourite, validate, run automation tests or give feedback.

## Favourites
The star in any list, or right-click → **Shared Library…** → **Add or Remove Favourite**. Favourites are yours alone, per world.

## Validation
Right-click → **Shared Library…** → **Validate Content**. It checks the document's structure, its Active Effect keys, its links and requirements, and compares the statistics recorded on it with what the system calculates. With the TRG Prime Codex module on, it also compares recorded Design Points and Effective Level with the Codex's calculation.

Results are Critical, Error, Warning, Unverified, Information or Passed, each with where, current value, expected value, why and a suggested correction. **Mark as intended** records that a difference is deliberate. Every report also lists what was **not** checked: no rules engine exists for those fields, and a field being filled in is never reported as correct.

## Automation tests
Right-click → **Shared Library…** → **Run Automation Tests**. It works on two temporary copies in their own folder, never on your document, scenes or encounters, and deletes them afterwards. It makes each attack, deals and heals damage against each listed immunity, resistance and weakness, applies and removes two conditions, switches each Active Effect and equips armour, and reports what it saw. Spellcasting, saves, criticals, reactions, areas, durations and anything needing a player are listed as Untested.

## Feedback
From an entry's preview, or **Review and Feedback** in the central window: record how an entry played (notes, encounter performance, balance, problems, suggestions, a recommended Effective Level and a recommendation). Feedback is kept beside the entry against the revision you played, and does not change the entry. You can withdraw your own.

## History and restoring
Right-click → **Shared Library…** → **View Version History** lists every revision with who, when and what changed. Any revision can be imported as a local copy or compared. Restoring an older revision publishes it as a new revision; nothing is erased.

## When something is wrong
| You see | What it means | What to do |
|---|---|---|
| **Offline** | GitHub could not be reached | Carry on; downloaded content works. It retries by itself |
| **Sign-in expired** or **Signed out** | The sign-in has lapsed (it lasts months) or was withdrawn | Settings → Shared Library → **Setup wizard** → Sign in |
| An entry under **Dependencies** | It needs a sourcebook or another entry this world does not have | Enable the sourcebook, or download the other entry |
| A picture replaced by a placeholder | The picture could not be downloaded | **Download This Entry Again** |
| "You may not…" | Your role does not allow it | Ask the administrator |
| Anything else | | Central window → **Diagnostics** → copy the report to the administrator. It contains no sign-in details |

## If the module is switched off or removed
Everything you imported keeps working: it is ordinary world content, and the pictures are stored outside the module's folder. The Shared compendia stay, as they were at the last synchronisation.
