# Cirku Privacy Policy

_Last updated: 24 December 2026 (Run on the web viewer)_

Cirku is a free, open-source desktop IoT simulator (GPL-3.0). This page explains, in plain
language, what data Cirku handles, where it goes and how you control it. Because Cirku is open
source, you can check every statement here against the code in this repository.

**The short version:** Cirku works without an account and keeps your projects on your computer.
Nothing is sent to us unless you sign in to use cloud features, or you turn on crash reports or
usage stats. Cirku has no ads, does not sell data and does not track you across apps or websites.

## 1. Data that stays on your computer

These never leave your computer unless you choose a cloud feature described below:

- **Projects and files**: your circuits, code, 3D room, dashboards and `.cirku` files.
- **Custom parts** you make or import, until you choose to upload one.
- **Settings**: layout, graphics quality, onboarding progress and your privacy choices.
- **Compiling and simulation**: sketches are compiled on your computer with a bundled
  `arduino-cli`. Simulated boards, Wi-Fi, MQTT and sensors run inside the app, unless you
  turn on **Real network** for a project (see section 5).
- **Your AI API key** (if you add one): stored in your operating system's keychain (Windows
  Credential Manager, macOS Keychain or the Linux Secret Service). Cirku never uploads it,
  never puts it in your projects and never shows it again after you save it.
- **Local MCP connection**: when you connect an outside AI app (for example Claude Desktop) to
  Cirku, it talks to Cirku on your own computer over a local connection protected by a
  per-session token.

## 2. Cirku account and cloud save (optional)

You only need an account if you want cloud save, version history, share links or part uploads.
Accounts and cloud data are hosted by [Supabase](https://supabase.com/privacy).

When you sign in (with an email link, GitHub or Google), we store:

- Your **email address** and sign-in details, handled by Supabase Auth. If you use GitHub or
  Google, we receive your basic profile from them (name and avatar), not your password.
- A **profile**: display name, avatar link and plan.
- **Projects you save to the cloud**: the project file, versions, thumbnails, 3D models and
  assets you add. Each saved version records a device label (your computer's name, for example
  "My-Laptop") so you can tell versions apart, and the date and size.
- **Share links** you create, with their expiry and whether you revoked them.
- **Custom parts you upload**, and a count of upload times used to apply fair-use limits.

Your cloud data is private to your account by default (enforced by database row-level security).
A project is visible to others only if you create a share link or make it public.

**Web viewer for share links:** a share link opens a page on GitHub Pages
(`m1cko25.github.io/Cirku/p/`). Anyone with the link can see the project's title, your display
name, the 3D scene, the wiring and each board's code, until you switch the link off in the app.
Real network settings, saved secrets, port names and other local settings are never part of a
shared project. The page sets no cookies and uses no analytics or trackers. It loads the project
from Cirku's Supabase backend; GitHub serves the page and, like any web host, may log visitors'
IP addresses (see GitHub's privacy statement).

Visitors can also run the project on that page. For this, the app compiles the code when you press
Share and stores the compiled code of each board with the project (newer versions of the app; it is
updated when the project is saved to the cloud, and deleted with the project). The project runs
inside the visitor's own browser: what they do there is not sent or saved anywhere, and the
project's code cannot contact other websites from the page.

**Marketplace (optional, from the version that has the Market button):** if you publish something,
Supabase stores your public name, your listing with its file and pictures, and your answers about who
made the parts. Everyone can see your public name and live listings. It also stores which items you
got, your reviews and your reports. Cirku removes real-network settings and folder paths from the
copy it uploads and warns about passwords in the code. Everyone who gets an item keeps the copy they
downloaded.

**Deleting:** Settings → Account → Delete account removes your account and all your cloud data,
including stored files. You can also delete single projects and share links at any time.
Projects on your computer are not touched.

## 3. AI assistant (optional, your own key)

The built-in assistant uses **your own Anthropic API key**. When you use it, Cirku sends your
message, the context you select (for example the selected parts, wiring, compile errors, serial
output or code) and the conversation directly from your computer to Anthropic's API
(`api.anthropic.com`). It does not pass through a Cirku server. Anthropic's handling of that data
is covered by [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy) and the terms
of your API account. If you don't add a key, nothing is sent.

If you connect an outside AI app over MCP instead, that app's own privacy policy applies to what
it does with the project information it reads.

## 4. Crash reports and usage stats (opt-in, off by default)

On first launch Cirku asks **"Help improve Cirku?"** with both switches **off**. Skipping the
question keeps them off. You can change your choice any time in Settings → Privacy.

- **Crash reports** (only if you turn them on): the error message and stack trace, the Cirku
  version and your operating system. File paths are shortened so your user name is removed.
  Never your projects, code, keys or files.
- **Anonymous usage stats** (only if you turn them on): which features are used from a fixed
  list (for example "app started" or "project started from a template"), with the Cirku version
  and operating system. No account, no project content.

Reports are sent without cookies or login details.

- **Crash reports go to [Sentry](https://sentry.io/privacy/)** (Functional Software, Inc.),
  directly from your computer, only when the Crash reports switch is on. Cirku sends only the
  report described above. Sentry is set not to store your IP address (it may keep the
  country it came from). No Sentry tracking
  script runs in the app: no breadcrumbs, screen recordings or session data.
- **Usage stats**: no service is set up yet, so nothing is sent even when that switch is on.
  This page will name the service before any stats are sent to it.

## 5. Other network requests

Cirku makes a few requests to download things it needs. These go to the listed providers, which
see your IP address as with any download, but no project data is sent (except with Real
network, which you turn on yourself):

- **Updates**: release builds may check GitHub Releases
  (`github.com/M1cko25/Cirku/releases`) for a newer, signed version.
- **Compilers and board cores**: downloaded on first use from their official sources
  (for example `ziglang.org`, `github.com` and `espressif.github.io`).
- **Python packages** for simulated Raspberry Pi boards: package details from `pypi.org` when
  you install one.
- **numpy and OpenCV** for simulated Pi cameras: downloaded once from `cdn.jsdelivr.net`, after
  you agree, the first time a Pi script imports them.
- **Webcam** (only if you pick it as a camera's picture source): the picture stays on your
  computer and is never uploaded.
- **Real network** (off by default, per project): when you turn it on in the Network panel,
  your simulated boards' HTTP and MQTT calls go from your computer to the hosts you allow, for
  example your own server on `localhost` or a public MQTT broker. Those hosts receive whatever
  your firmware sends and see your IP address, as with any request from your computer. The first
  call to each new host asks you to allow it once, always for this project, or block it. Cirku
  does not send this traffic to us. Secrets you add for it (API keys, broker passwords) are kept
  in your operating system's keychain and are never written into your project files. A project
  someone shares with you, or a template, opens with Real network off. An AI assistant cannot
  turn it on.
- **Feedback**: Help → Send feedback opens a prefilled issue on GitHub in your browser. Nothing is
  sent until you submit it there, and anything you post on GitHub is public.

## 6. Children

Cirku is meant for students, hobbyists and engineers. It does not knowingly collect personal data
from children under 13 (or the minimum age in your country). Cirku works fully without an account.

## 7. Your rights

You can see, export (your `.cirku` files), correct or delete your data at any time from the app.
For anything else, including a data protection request under GDPR or similar laws, open an issue at <https://github.com/M1cko25/Cirku/issues> (do not post personal details
there; ask for a private contact instead).

## 8. Changes

Changes to this policy are made in this file, so its full history is visible in the repository.
Significant changes will be noted in the release notes.
