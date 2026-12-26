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

## Setup
Everything runs on your Mac. The page and the sidebar only work while the chats are running there.

**You need** a Mac signed in to iMessage in the Messages app, with a conversation already started with each agent. Python comes with
Apple's command line tools: run `xcode-select --install` if you don't have them.

### 1. Get the code
```bash
git clone https://github.com/Vedant2100/agents-chat.git
```
Open `chats.json` and keep only the agents you text. Each `"name"` must match the contact or group name in Messages.

### 2. Start the chats
Double-click **Start Chats** (`Start Chats.command`) in the folder and keep its window open. macOS needs two permissions:

| Permission | Why | How |
|---|---|---|
| Full Disk Access | To read your messages | System Settings > Privacy & Security > Full Disk Access: turn on **Terminal**, then quit and reopen it |
| Automation | To send through Messages | Click **Allow** when macOS asks, the first time you send |

Open http://127.0.0.1:8764. If your chats are there, it works.

### 3. Add the sidebar
For Chrome, Brave and other Chromium browsers with extension sidebars (116 or later).

1. Open `brave://extensions` or `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension` folder.
3. A setup page opens. It checks that the chats are running, that your agents were found, and asks for the microphone.
4. Click the Agents icon in the toolbar to open or close the sidebar. If it isn't there, look under the puzzle piece and pin it.

To see the setup page again, right-click the icon and choose **Options**. After updating the code, click the reload arrow on
the extension's card, then reopen the sidebar.

### 4. Talk instead of type (optional)
For the microphone in your agents' message box. Speech is turned into text on your Mac by Whisper, which needs two things: the program,
from [Homebrew](https://brew.sh), and its speech model, a 574 MB download. Run these in Terminal:
```bash
brew install whisper-cpp
```
```bash
curl -L --create-dirs -o "$HOME/Library/Application Support/InstinctChat/models/ggml-large-v3-turbo-q5_0.bin" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
```
The extension's setup page says **Ready** next to Voice typing when both are there. ChatGPT, Claude and Muse use their own dictation, not this.

Allow the microphone on the extension's setup page for the sidebar, and when the browser asks for the web page. The browser itself must
also be on in System Settings > Privacy & Security > Microphone.

### 5. Start with your Mac (optional)
Add **Start Chats** in System Settings > General > Login Items.

### If something is wrong
| You see | Do this |
|---|---|
| "The chats aren't running" or a page that won't load | Start the chats again (step 2) |
| "macOS blocked access to your Messages" | Turn on Full Disk Access for Terminal, then quit and reopen it |
| "Couldn't find a conversation" | Fix the name in `chats.json`, or set `"handle"` to the number or email, then restart the chats |
| The microphone is blocked | Right-click the Agents icon, choose **Options** and follow the Microphone line |

The log is `~/Library/Logs/InstinctChat.log` when started with `run.sh`; Start Chats shows it in its window. `INSTINCT_DRYRUN=1` runs without sending anything.

### Add an agent
Add an entry to `chats.json` with the Messages group name or contact name and a free port.
If the name is ambiguous, set `"handle"` to the phone number or email.
`"theme"` is `scarlet`, `turquoise`, `violet`, `blue` or `orange` (leave out for blue); `"icon"` names a pair of files in `icons/` (`.svg` and `.png`). Then restart the chats.

## What it does
- Reads `~/Library/Messages/chat.db` read-only; sends through Messages via AppleScript.
- **Attachments:** `+` button, paste (⌘V), or drag-and-drop. Files are saved to
  `~/Pictures/Chat Uploads/` (Messages only reliably sends from there) and sent to the chat.
- **Voice:** the mic button (or holding Space) records and shows live text, transcribed on this Mac with whisper.cpp, in
  the message box to review before sending. `WHISPER_MODEL` picks another model file. Recordings are deleted after transcription.
- **Queue:** while your message is the latest (for up to 30 minutes), Enter holds a text until the other side has replied and gone quiet
  for 8 seconds. Queued texts show in the chat as dashed bubbles: click one to edit it, drag to reorder. ⌘Enter skips the wait. Queued texts go out one per reply, even with the page closed, and survive restarts
  (`~/Library/Application Support/InstinctChat/queue-<port>.json`).
- **Reply to a highlight:** select part of their message, then type, talk or click Reply. The selected
  text is sent above your reply so the agent knows what you mean.
- **Reactions:** tapbacks and emoji reactions show on the message they belong to (view only).
- **Background:** a star field, built into `index.html`, with light and dark versions.
  (`/wallpaper` still serves the Mac desktop picture, but the page no longer uses it.)

## All chats on one page
`unified.html` (port set by `"unified"` in `chats.json`) shows one agent at a time, each in its own copy of `index.html`.

- **Dot:** that agent asked something and you haven't answered. It is a simple check for a question mark.
- **↑** and **↓** switch chats while the box is empty. In the sidebar they go on to the sites and
  notes; press **Enter** to type in one.
- **`@poke …`** or **`@all …`** sends to other agents without leaving this one. Highlight text first to pass it on.
- **⌘/** or the keyboard button lists the shortcuts.

**The list:** agents and groups sit on the left. **⌘B** hides or shows it.
**Set rows aside:** drag one to the bottom of the list, or right-click it; do the same to bring it back. Dragging within the list reorders it, sites and notes included.
Agents set aside still get messages and show their red dot, but the arrows, `@all` and the title's count skip them.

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
the sidebar uses that. See [Setup](#3-add-the-sidebar) to install it.

**Ask an agent:** highlight text on any page, right-click and choose **Ask an agent**. The text and the page's address go into the message box of
the agent on screen, for you to add to and send. The extension sees only what you highlighted.

**Notes:** an item in the list. Each note fills the page: type, and paste or drop images. While notes are open, **+** in the list adds
another. Swipe sideways or press **←** and **→** to turn pages; while you edit, the keys turn the page only at the start or end of the text.
With two or more notes, the first page lists their titles (each note's first line): **Esc**, or the Notes icon again, goes back there. They save as you type and stay in this
browser. Reloading or updating the extension keeps them; **removing the extension deletes them**.

Links between a site's own pages stay in the sidebar; links to anywhere else open in a tab. Click a site's icon again to go back to its
first page. The reload button at the bottom of the list reloads the page that is open. Signing in works best in a tab: sign-in pages refuse to open in the sidebar, and the extension leaves that alone. Then
click the site's icon again.

Those sites tell browsers not to show them inside another page. The extension lifts that for the sidebar only, by removing two of their
security headers there (`X-Frame-Options` and `Content-Security-Policy`); tabs keep both. Artifacts and other content the sites load from
`claudeusercontent.com` and `oaiusercontent.com` keep their policy, less the line about who may show them. A small script on the three
sites handles links and reloads artifacts, in the sidebar only. Nothing from the sites is saved or sent anywhere. Access to the chat page
is what lets the sidebar and the tab share one list order.

## Mac app
`mac/build.sh <folder>` builds `Agents.app`: the page above in its own window, with a count on the Dock icon.

- **⌥⌘A** shows or hides it from anywhere on the Mac.
- Rebuilding changes the app's signature, so macOS asks for the microphone again.

## Ideas
[`ideas/`](ideas/) describes One room: running both agents from a single conversation, with GitHub issues as the memory.
