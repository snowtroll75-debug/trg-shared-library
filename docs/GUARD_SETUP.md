# Installing the library guard (administrator)

The guard is a GitHub Actions workflow in the **data** repository. It checks every push against the library's role rules and undoes a push that breaks them. The module already refuses what a role may not do; the guard is for anyone who changes the repository without the module.

**Status: installed in `snowtroll75-debug/trg-shared-library-data` on 25 Dec 2026 and proven with one accepted and one refused push.**

## Before installing
- Every Gamesmaster must be on module **0.3.0 or later**. An update published by an earlier version does not keep the revision it replaces, and the guard would undo it.
- GitHub Actions must be allowed for the repository (Settings → Actions → General). A private repository on a free account includes 2,000 minutes a month; one check takes well under a minute.

## Install
Copy these three files from `data-repo-template/.github/` in the module's repository into the data repository, at the same paths, and commit them to `main`:

- `.github/workflows/guard.yml`
- `.github/scripts/guard.mjs`
- `.github/scripts/roles.mjs`

The Shared Library's GitHub App cannot write workflow files, so this is done once by the repository's owner (on github.com: Add file → Create new file, or from a clone).

The workflow asks for write access itself (`permissions: contents: write`), which was enough in this repository. If an undo ever fails with a permission error, set Settings → Actions → General → Workflow permissions to **Read and write permissions**.

## What it does
- Reads who pushed from GitHub's own record of the authenticated account, never from commit author fields.
- Reads roles from the library **as it was before the push**, so nobody can promote themselves in the push being judged.
- If the push is within the rules: nothing.
- If not: one new commit puts every file back as it was, adds a record under `archive/guard/`, and the run is marked failed (GitHub emails the pusher and the repository's owner). The rejected commit stays in the history.

## Updating
When the module's `module/roles.mjs` changes, copy it again to `.github/scripts/roles.mjs`. A test in the module keeps the template's copy identical to the module's.

## Removing
Delete the workflow file. Nothing else depends on it.
