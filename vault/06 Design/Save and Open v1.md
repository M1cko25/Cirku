---
tags: [design, ui, phase-1]
status: approved by Mico 2026-12-15 ("nice, thats good, ask joshua to build it")
updated: 2026-12-15
---
# Save and Open v1 (step 1.6)

Written UI description, **approved by Mico on 2026-12-15** ([[Decisions]] ADR-015). Builds on
[[Editor Shell v1]] and [[Part Placement v1]]. No Figma calls.

## 1. File menu
- The Cirku logo + name in the top-left becomes a **menu button** (small chevron next to "Cirku").
- Items, with shortcuts on the right: **New project** (Ctrl+N), **Open…** (Ctrl+O), **Open recent ▸**,
  **Save** (Ctrl+S), **Save as…** (Ctrl+Shift+S), separator, **Show in folder**, **Quit** (Ctrl+Q).
  On macOS the shortcuts use Cmd.
- **Open recent** lists the last 10 files (name + folder, greyed if the file was moved or deleted;
  clicking a missing one offers to remove it from the list), plus "Clear recent".

## 2. Saving
- Projects are single `.cirku` files (the project JSON). **Save** on a never-saved project opens the
  system "Save as" dialog, defaulting to `Documents/Cirku/<project name>.cirku`.
- The top bar shows the **file name** where it now shows "Untitled", and the status next to it:
  "Saved" (grey), "Unsaved changes" (with a small orange dot), "Saving…", or "Couldn't save" (red,
  hover shows the reason, click retries).
- The window title becomes `<project name> — Cirku`, with a `•` when there are unsaved changes.
- Renaming the project in the top bar does **not** rename the file.

## 3. Opening
- **Open…** shows the system file dialog filtered to `.cirku`. Double-clicking a `.cirku` file in
  Explorer/Finder opens it in Cirku (file association, set by the installer).
- If the file is from a newer Cirku or is damaged, a dialog says so in plain words ("This project was made
  with a newer version of Cirku" / "This file is damaged and can't be opened") and nothing is changed.
- Opening clears the undo history.

## 4. Unsaved changes prompt
- New, Open, Open recent or closing the window with unsaved changes shows a small dialog:
  "Save changes to <name> before closing?" with **Save**, **Don't save**, **Cancel**.

## 5. Autosave and crash recovery
- While there are unsaved changes, Cirku quietly writes a **backup copy** to its app data folder every
  30 seconds (never over your own file). This does not change the "Unsaved changes" status.
- If Cirku closed without saving (crash or power loss), on next start a dialog says
  "Cirku closed unexpectedly. Restore your unsaved work from <time>?" with **Restore** and **Discard**.
  Restore opens it as unsaved changes, so you still choose where to save it.

## 6. Start-up
- Cirku still starts on an empty "Untitled" project (no start screen in this step); recent files are in
  the File menu.

## Not in this step
Cloud save and sharing (Phase 4), a start/welcome screen, project templates, auto-saving into your own
file, version history.
