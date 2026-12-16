---
tags: [design, ui, phase-4]
status: approved by Mico 2026-12-16 ("yup, order joshua")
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

## E. Limits (4.7)
- Messages, not new screens: "This model is too big to upload (max 50 MB)", "You've made many share
  links today, try again tomorrow". Numbers to be decided with Mico; above are placeholders.

## Out of scope for Phase 4
- Teams, comments, real-time co-editing, the web viewer (grows from the landing page later), paid plans.
