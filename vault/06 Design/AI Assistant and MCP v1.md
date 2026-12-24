---
tags: [design, ui, phase-6]
status: approved by Mico 2026-12-17 ("goods, start phase 6 now")
updated: 2026-12-17
---
# AI Assistant and MCP v1 (Phase 6 screens: steps 6.2–6.8)

Written UI description per [[Decisions]] ADR-015. No Figma calls. Builds on the Phase 1–5 screens.
Engine-only work (6.0 Uno speed, 6.1 `project-api` commands) has no screens of its own.

**Who pays for the AI:** decided 2026-12-17 (ADR-055): Cirku runs no AI proxy and pays nothing.
The assistant uses the user's own key, or the user's own Claude app over MCP.
## A. AI settings (Settings → AI) (6.2)
- New **AI** section in Settings, between Compilers and Cloud server.
- **Provider**: Anthropic (Claude), default. Field **API key** (masked, "Paste your key", eye button to show). The key is stored in the OS keychain through Tauri, never in the project file or in Supabase; a **Remove key** button clears it.
- **Model**: dropdown filled from the provider's model list after the key is checked; default the current recommended Claude model. A one-line note under it: "Usage is billed to your own Anthropic account."
- **Test key** button: shows "Connected · Claude …" in green, or the provider's error in red.
- **No key yet**: the section shows a short explainer and a link to get a key, plus "Or connect your own Claude app instead" linking to section D.

## B. Assistant panel (right rail) (6.3, 6.4, 6.6)
- New **ASSISTANT** item in the left rail (sparkle icon) under NETWORK; opens a panel on the right side, same width as the Inspector, which it replaces while open (the Inspector comes back when it closes).
- **Header**: "Assistant", the model name in small grey text, a **mode switch** with two pills: **Explain** (default) and **Suggest**, and a "New chat" icon button.
- **Context chips** above the input show what the assistant can see, each removable: the selected part(s), "Wiring", "Serial (last 200 lines)", "Terminal", "Compile errors", "Code: sketch.ino". By default: the selection plus anything with an error.
- **Chat**: messages in the usual chat style; answers stream in; code blocks have a Copy button; part and pin names in answers are links that select and frame that part in 3D.
- **Explain mode**: answers only, no changes to the project.
- **Suggest mode**: the answer ends with a **proposed change card**: a list of steps in plain words ("Add LED · 5 mm red", "Wire D13 → LED anode", "Set resistor to 220 Ω", "Replace sketch.ino (+12 −3 lines)"), each with a small icon. Buttons **Apply all**, **Apply selected** (checkboxes per step) and **Discard**. Code changes open a side-by-side diff on click.
- **Electrical check after apply** (6.4): the same rule checks as Problems run; any warning shows in the card ("⚠ 5 V into a 3.3 V pin on ESP32 D4") and is sent back to the assistant, which may propose a fix.
- **Undo**: every applied change is one project version with author "AI" (shown with the sparkle icon in File → Versions) and one Ctrl+Z.
- **Empty state**: three example prompts as buttons ("Why isn't my LED blinking?", "Add a DHT22 to my ESP32 and print the temperature", "Explain this compile error").
- **No key**: the panel shows "Add your API key in Settings → AI, or connect your own Claude app" with both buttons.

### B.1 Connected AI app in the panel (v1.1.1, approved by Mico 2026-12-24)
Replaces the "No key" line above and the place of the mode switch. Picture: ![[assistant-panel-connected-app.png]]
- **No key, no app:** two choices, "Use your own Claude app" and "Chat in this panel" (needs an API key). No Explain / Suggest, model name or New chat.
- **No key, app connected:** "Claude Desktop is connected. Chat there, and changes appear here.", a Read only / Read and write switch (the same setting as in section D), the last five calls in plain words, and a link to the connection settings.
- **With a key:** the chat, with a one-line hint for Explain and Suggest. A connected app is one line on top that opens to the same details.
- An app counts as connected once it has sent something to this Cirku window. If Cirku was opened after the AI app, that is the app's next use of Cirku.

## C. Custom parts from the assistant (6.8)
- In Suggest mode, "Make a part for the gizDuino from this datasheet" (with a PDF dropped onto the input, or a link) returns a change card with a **3D preview** of the proposed part (turntable, pins labelled) and the steps "Create part gizDuino", "Save to My parts". Apply saves it to My parts locally; nothing uploads unless the user uploads it later as today.

- **As built (6.8, [[Decisions]] ADR-061/062):** a PDF dropped on the input shows as a chip (links are not opened: "paste the text instead"). The card has a locked "Create part X" line, the turntable with a label on each pin, and `Save "X" to My parts`; Undo removes the saved part. Upload is not on the card: `upload_custom_part` (MCP, write access, signed in) only opens My parts and the user picks the visibility there.

## D. Connect an AI (local MCP) (6.5)
- Opened from **Settings → AI → Connect your own AI app** and from the assistant panel's no-key state.
- A dialog **"Connect an AI app"** with tabs **Claude Desktop**, **Claude Code**, **Other MCP app**.
  - Each tab: two or three numbered steps and a read-only config box with a **Copy** button (for Claude Code, the one-line `claude mcp add …` command; for Claude Desktop, the JSON block and the path of its config file with an **Open file location** button).
  - **Access**: radio **Read only** (inspect, run, observe) / **Read and write** (also build, change code and wiring). Default Read only.
  - **Status line**: "Not connected" (grey), "Connected · Claude Code" (green dot) with "Disconnect" while a client is attached, plus the last few tool calls in a small log ("compile · 2 s ago").
- Only the project open in this window is visible to the AI; each AI change appears in Versions with author "AI (Claude Code)" and can be undone. Compile and run are rate-limited (shown in the log when hit).

## E. Not in v1
- A Build mode where the assistant edits directly without the change card.
- Voice input, images from the 3D view sent to the model, other providers besides Anthropic (added later in the same settings).

## Decision (ADR-055)
Approved by Mico 2026-12-17: **no `ai-proxy`**. The built-in assistant uses the user's own API key (A); people with a Claude subscription connect Claude Desktop or Claude Code over MCP (D). Cirku pays nothing for AI.
