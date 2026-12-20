---
tags: [report, release, signing]
updated: 2026-12-19
author: Joshua (Orca bot, Claude Sonnet 5.5)
status: draft
---
# Release setup (what Mico must do)

Pipeline built in chunk E (ADR-076): `.github/workflows/release.yml` runs on a `v*` tag (or by hand), builds Windows, macOS and Linux installers, and attaches them to a **draft** GitHub release. It signs only when the secrets below exist. Nothing is published for you.

## 1. Updater signing key (free)
1. Locally: `npm run tauri -w @cirku/desktop -- signer generate -w "$HOME/.tauri/cirku.key"` (writes a key pair into your home folder; no system install).
2. GitHub repo → Settings → Secrets → Actions: `TAURI_SIGNING_PRIVATE_KEY` (key file content), `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
3. Repo → Settings → Variables: `TAURI_UPDATER_PUBKEY` = the **public** key (content of the `.pub` file). The workflow puts it into `tauri.release.conf.json` (`REPLACE_WITH_PUBLIC_KEY` stays in the repo).
4. Never commit the private key. Without these, releases build without the updater.
5. The update feed `latest.json` is written by the `updater-feed` job in release.yml (script `apps/desktop/scripts/updater-feed.mjs`) from the `.sig` files and attached to the draft release. It goes live only when the draft is **published** (not as a pre-release), because the app reads `/releases/latest/download/latest.json`. Still open: nothing in the app checks for updates yet; that prompt needs Mico's OK first (ADR-015).

## 2. Windows signing (SignPath Foundation, free for open source)
Apply at signpath.org/foundation, create the project and signing policy, add secret `SIGNPATH_API_TOKEN` and variable `SIGNPATH_ENABLED=true`, then wire the `signpath/github-action-submit-signing-request` step in the marked placeholder. Also needs a code signing policy page (can live on the site, `apps/site`).

## 3. macOS (Apple Developer, paid, yours to decide)
Secrets: `APPLE_CERTIFICATE` (base64 .p12), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (app-specific), `APPLE_TEAM_ID`. Tauri signs and notarizes when they are set.
Not done: signing the bundled AVR toolchain binaries (7.8) and the first-use Zig download. After the first signed build, test on a Mac whether they run un-notarised from app data; if not, sign them in CI before `tauri build`.

## 4. Linux
AppImage, .deb and .rpm are built unsigned. Test the Zig download and an ESP32 compile on a real Linux machine (not done).

## 5. Site
`apps/site` is static source (`npm run build -w @cirku/site`). Host it yourself (GitHub Pages is free); not deployed.

## 6. Installer sizes
CI (`check` → `build`) and the release workflow write installer sizes to the run summary (Actions → run → Summary). Copy them into [[Handoff Log]] after the first run; none were measured locally.
