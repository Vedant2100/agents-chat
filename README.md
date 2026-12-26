# agents-chat

Clean local web pages for single iMessage conversations. One stdlib-only Python process
serves every chat in `chats.json` on its own port, bound to 127.0.0.1:

| Chat     | URL                     |
|----------|-------------------------|
| All      | http://127.0.0.1:8764   |
| Instinct | http://127.0.0.1:8765   |
| Pally    | http://127.0.0.1:8766   |
| Poke     | http://127.0.0.1:8767   |
| Gemini   | http://127.0.0.1:8768   |
| Hark     | http://127.0.0.1:8769   |

- Reads `~/Library/Messages/chat.db` read-only; sends through Messages via AppleScript.
- **Attachments:** `+` button, paste (⌘V), or drag-and-drop. Files are saved to
  `~/Pictures/Chat Uploads/` (Messages only reliably sends from there) and sent to the chat.
- **Voice:** the mic button (or holding Space) records and shows live text, transcribed on this Mac with whisper.cpp, in
  the message box to review before sending. Needs `brew install whisper-cpp` and
  `ggml-large-v3-turbo-q5_0.bin` in `~/Library/Application Support/InstinctChat/models/`
  (override with `WHISPER_MODEL`). Recordings are deleted after transcription.
- **Queue:** while your message is the latest (for up to 30 minutes), Enter holds a text until the other side has replied and gone quiet
  for 8 seconds. Queued texts show in the chat as dashed bubbles: click one to edit it, drag to reorder. ⌘Enter skips the wait. Queued texts go out one per reply, even with the page closed, and survive restarts
  (`~/Library/Application Support/InstinctChat/queue-<port>.json`).
- **Reply to a highlight:** select part of their message, then type, talk or click Reply. The selected
  text is sent above your reply so the agent knows what you mean.
- **Reactions:** tapbacks and emoji reactions show on the message they belong to (view only).
- **Background:** the star field from vedant2100.github.io, built into `index.html`, with light and dark versions.
  (`/wallpaper` still serves the Mac desktop picture, but the page no longer uses it.)

## All chats on one page
`unified.html` (port set by `"unified"` in `chats.json`) shows one agent at a time, each in its own copy of `index.html`.

- **Dot:** that agent asked something and you haven't answered. It is a simple check for a question mark.
- **Enter** with the box empty goes to the next agent with a dot. **↑** and **↓** switch chats while the box is empty.
- **`@poke …`** or **`@all …`** sends to other agents without leaving this one. Highlight text first to pass it on.
- **⌘/** or the keyboard button lists the shortcuts.

**The list:** agents and groups sit on the left. **⌘B** hides or shows it.
**Set agents aside:** drag one to the bottom of the list, or right-click it; do the same to bring it back. Dragging within the list reorders it.
Agents set aside still get messages and show their red dot, but the arrows, empty Enter, `@all` and the title's count skip them.

**Groups:** **+** makes a real iMessage group. Pick agents, add phone numbers or emails, and Messages opens with everyone filled in;
press send there once and the group opens here. Picking the same people again opens the group that exists.
In a group, `@name` is sent as text, `@all` elsewhere skips groups, and Enter never queues. The **×** on its row only takes the group
off the list. Groups are kept in `~/Library/Application Support/InstinctChat/groups.json`.
Agents that text from a business account can't join groups, and some may ignore them.

The layout is kept per browser, and separately in the Mac app.

**ChatGPT, Claude and Muse** are links to their real sites, under the agents. They open in a tab.

## Sidebar
`extension/` puts the page above in the browser's sidebar, next to whatever tab is open. There, ChatGPT, Claude and Muse open inside
the sidebar too, beside the list; click an agent to go back. ⌘-click opens one in a tab. If you are signed in to a site in the browser,
the sidebar uses that. It works in Chrome, Brave and other Chromium browsers with extension sidebars (116 or later), on this Mac only.

1. Open the browser's extensions page (`brave://extensions` or `chrome://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension` folder. Click its icon to open or close the sidebar.

The first time you talk in the sidebar, a tab opens to ask for the microphone.

Those sites tell browsers not to show them inside another page. The extension lifts that for the sidebar only, by removing two of their
security headers there (`X-Frame-Options` and `Content-Security-Policy`); tabs keep both. That needs access to those three sites,
and the extension reads nothing from them. Its access to the chat page is what lets the sidebar and the tab share one list order.

## Mac app
`mac/build.sh <folder>` builds `Agents.app`: the page above in its own window, with a count on the Dock icon.

- **⌥⌘A** shows or hides it from anywhere on the Mac.
- Rebuilding changes the app's signature, so macOS asks for the microphone again.

## Ideas
[`ideas/`](ideas/) describes One room: running both agents from a single conversation, with GitHub issues as the memory.

## Add a chat
Add an entry to `chats.json` with the Messages group name or contact name and a free port.
If the name is ambiguous, set `"handle"` to the phone number or email.
`"theme"` is `scarlet`, `turquoise`, `violet`, `blue` or `orange` (leave out for blue); `"icon"` names a pair of files in `icons/` (`.svg` and `.png`).

## Running
`Instinct Chat.app` (in `~/Documents/Instinct Chat`) launches `instinct_server.py` there, which is (see `extras/instinct_server_shim.py`)
now a shim that runs this repo's `server.py` — the app keeps its Full Disk Access.
Alternatively double-click `Start Chats.command` (Terminal then needs Full Disk Access).

Logs: `~/Library/Logs/InstinctChat.log`. Dry run (no sends): `INSTINCT_DRYRUN=1`.
