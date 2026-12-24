---
tags: [design, ui, phase-4]
status: approved by Mico 2026-12-16 ("yup, order joshua"); built on phase-4/cloud (steps 4.2–4.9)
updated: 2026-12-16
---
# Accounts and Cloud v1 (Phase 4 screens: steps 4.2–4.9)

**Approved by Mico on 2026-12-16.** Written UI description per [[Decisions]] ADR-015. No Figma calls. Builds on the Phase 1–3 screens.
**Rule for all of it:** Cirku works fully signed out; the local `.cirku` file stays the source of truth.

## A. Sign in (4.2)
- Top bar, right side: a **Sign in** button (signed out) or a round **avatar** (signed in).
- **Sign in dialog** (small, centred): Cirku logo, "Sign in to save projects to the cloud and share them",
  then three buttons: **Continue with GitHub**, **Continue with Google**, **Email me a sign-in link**
  (email field appears under it). Footer: "You can use Cirku without an account."
- Clicking a button opens the **system browser**; the dialog shows "Finish signing in in your browser…"
  with a spinner and **Cancel**. When the browser sends you back (`cirku://auth-callback`), the dialog
  closes and a toast says "Signed in as mico@…".
- **Avatar menu:** name and email · My cloud projects · My parts (cloud) · Settings → Account · Sign out.
- **Settings → Account:** name, avatar, email, storage used ("12 MB of 500 MB"), Sign out, Delete account.
- **Sign-out confirmation** (approved by Mico 2026-12-16, "yup, good to me"): Sign out (avatar menu or
  Settings → Account) opens a small dialog: **"Sign out of Cirku?"**, "Your projects stay on this PC. Cloud
  sync stops until you sign in again." If changes have not synced yet, a yellow line: "N changes haven’t
  synced to the cloud yet. Sign out anyway?" Buttons **Cancel** and **Sign out** (red, destructive). After
  signing out, the existing "Signed out" toast.
  - Built 2026-12-16 on `phase-4/sign-out-confirm` (`06 Design/assets/phase-4-sign-out-confirm.png`). N = edits to the
    open cloud project since its last successful sync (commands, undo/redo, code edits; not camera moves); a save
    still syncing, offline or failed counts at least 1; projects kept only on this PC count 0.

## B. Cloud save and sync (4.3)
- Signed in, **Save** writes the local file and then syncs it. Status bar shows the state next to
  "Saved": a small cloud icon — **Synced** · **Syncing…** · **Offline, will sync later** · **Sync error** (click for details).
- A new project gets a one-time question on first save while signed in: "Also keep this project in
  your cloud?" **Yes** / **Only on this PC** (changeable later in File → Project settings).
- **File → Open from cloud…** (also in the start screen): a list with thumbnail, name, last changed,
  size, and a search box; **Open** downloads it to a local folder (default `Documents/Cirku`) and opens it.
  Row menu: Rename · Download a copy · Version history · Delete from cloud.
- **Version history:** list of saved versions (date, PC name); **Open this version** as a copy.
- **Conflict prompt** (same project changed on another PC): "This project changed on *LAPTOP-2* since
  you last opened it." Buttons: **Keep mine** · **Use the cloud one** · **Keep both** (saves yours as a copy).

## C. Share (4.5–4.6)
- Top bar **Share** button (next to the avatar). Signed out, it opens the sign-in dialog first.
- **Share dialog:** project name, a read-only link `https://…/p/<slug>` with **Copy link**, a switch
  **Link sharing on/off**, and a note "Anyone with the link can view and remix. They can't change your project."
  The project must be synced; if not, the dialog syncs it first.
- **Opening a shared link** in Cirku (`cirku://open/<slug>`): the project opens **read-only** with a
  yellow bar at the top: "Shared by *Mico* · read-only" and a **Remix** button (saves a local copy you can edit).
  Run, Pause and the World panel still work in read-only; editing, wiring and code edits do not.
- **Share landing page** (web, when the link is opened in a browser): project title, thumbnail, owner,
  **Open in Cirku** and **Download Cirku** (for Windows / macOS / Linux). Plain, light page in Cirku's colours.

## D. Custom parts upload (4.9)
- In **My parts**, each custom part gets a **Visibility** menu: **Only me** (default, stays local) ·
  **Private in my cloud** · **Unlisted (anyone with link)** · **Public**. Public and unlisted parts keep
  the "AI-made, unverified" badge if they had it.
- Upload shows a progress bar on the part card; size limit message if too big.
- **Updating an uploaded part** (approved by Mico 2026-12-16, "ok"): when a custom part that is already in the
  cloud is edited, its card in My parts shows a small orange **"Changed"** badge next to the visibility button.
  The visibility menu gets a new top item **"Upload new version"** (usual progress bar on the card). Projects
  that already use the old version keep it; people who add the part afterwards get the new one. Nothing
  uploads by itself; without an upload the badge just stays.

## E. Limits (4.7)
- Messages, not new screens: "This model is too big to upload (max 50 MB)", "You've made many share
  links today, try again tomorrow". Numbers to be decided with Mico; above are placeholders.

## As built (2026-12-16, branch `phase-4/cloud`)
- **Updating an uploaded part** (branch `phase-4/part-reupload`, ADR-040): `phase-4-part-reupload.png` ("Changed" badge and "Upload new version" in the menu). On the narrow card the visibility button shows only its icon while the badge is there; the label stays in its tooltip and screen-reader name. Changed = the local package's SHA-256 differs from the uploaded one.
Checked in the running app (`npm run dev`, local Supabase stack) over CDP; screenshots in `06 Design/assets/`:
- Sign in: `phase-4-sign-in.png`, `phase-4-sign-in-sent.png` (magic link; the link came back through the real `cirku://auth-callback` deep link).
- Sync: `phase-4-keep-in-cloud.png`, `phase-4-synced.png` (status bar "Synced"), `phase-4-conflict.png`, `phase-4-version-history.png`, `phase-4-open-from-cloud.png`, `phase-4-account-settings.png` (storage used).
- Share: `phase-4-share-dialog.png`, `phase-4-share-read-only.png` (opened signed out through `cirku://open/<slug>`), `phase-4-remix.png`, `phase-4-share-page.png`.
- Parts: `phase-4-my-parts.png`, `phase-4-part-visibility.png`, `phase-4-part-uploaded.png`.
- Limits: `phase-4-limit-message.png` ("This project is too big to sync (max 10 MB without its models).").

Differences from the text above:
- There is no start screen yet, so **Open from cloud…** is in the File menu and the account menu (**My cloud projects**).
- While the conflict prompt is open, the status bar reads **Sync error**; it stays so if the prompt is cancelled. The prompt opens on top of the Share dialog; if it is cancelled there, Share shows **Choose a version**, which asks again.
- GitHub and Google buttons are in place but need Mico's OAuth apps (see [[Project State]]); only the magic link was tested.
- Editing a custom part that is already uploaded does not re-upload it; switch its visibility off and on to update it.
- Decisions: [[Decisions]] ADR-033 to ADR-038.

## Out of scope for Phase 4
- Teams, comments, real-time co-editing, the web viewer (grows from the landing page later), paid plans.
