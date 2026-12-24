# Administrator: setting up sign-in (once)

You do this once. Other Gamesmasters only type a code.

## 1. Create the two repositories
On GitHub, **New repository**, owner `snowtroll75-debug`:
- `trg-shared-library` — **Public**, no README.
- `trg-shared-library-data` — **Private**, tick **Add a README** (so the `main` branch exists).

## 2. Register the GitHub App
1. GitHub → your picture → **Settings** → **Developer settings** → **GitHub Apps** → **New GitHub App**.
2. **GitHub App name**: `TRG Prime Shared Library` (any free name).
3. **Homepage URL**: `https://github.com/snowtroll75-debug/trg-shared-library`.
4. **Callback URL**: leave empty. **Expire user authorization tokens**: leave ticked.
5. Tick **Enable Device Flow**.
6. **Webhook**: untick **Active**.
7. **Repository permissions** → **Contents**: **Read and write**. Leave everything else at No access (Metadata: Read-only is added for you).
8. **Where can this GitHub App be installed?** → **Any account**. This matters: GitHub lets nobody but the owner sign in to an App set to "Only on this account", so your friend could not sign in. "Any account" gives nobody access to anything: a sign-in reaches only repositories where the App is installed *and* that person is a collaborator, which is `trg-shared-library-data` alone.
9. **Create GitHub App**. On the next page copy the **Client ID** (it begins `Iv23`). It is not a secret. Do **not** generate a client secret or a private key: neither is used.
10. Left menu → **Install App** → **Install** on your account → **Only select repositories** → `trg-shared-library-data` → **Install**.

## 3. Upload the relay
1. Open `relay/relay.php` in a text editor. Replace `PUT-YOUR-GITHUB-APP-CLIENT-ID-HERE` with the Client ID. Save.
2. Upload it to your webspace, for example `https://trarisgames.co.uk/shared-library/relay.php`. The address must be HTTPS.
3. Check: opening that address in a browser shows `{"error":"method_not_allowed"}`. That is correct.

The relay holds no password or key, stores nothing and logs nothing. It passes two sign-in calls to GitHub for your App only.

## 4. In Foundry
Settings tab → **Shared Library** → follow the wizard. Repository owner `snowtroll75-debug`, name `trg-shared-library-data`, branch `main`, then the relay address and the Client ID.

## Adding another Gamesmaster
Repository `trg-shared-library-data` → **Settings** → **Collaborators** → **Add people**. They accept the invitation, install the module, and use the same four values in the wizard. When they sign in, GitHub asks them to authorise the App; that grants it nothing beyond the one repository.

## Withdrawing access
Remove the collaborator from the repository. Their sign-in stops working at once for the library. They can also revoke the App themselves under GitHub → Settings → Applications → Authorized GitHub Apps.
