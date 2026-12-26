# agents-chat

Your iMessage agents on one page and in your browser's sidebar, next to ChatGPT, Claude, Muse and your notes. It runs only on your Mac.

## Setup
**You need** a Mac signed in to iMessage, with a conversation already started with each agent. The sidebar needs Chrome, Brave or another
Chromium browser (116 or later).

### Let your AI do it
Paste this into an AI that can run commands on your Mac, such as Claude Code or Codex:

```text
Set up https://github.com/Vedant2100/agents-chat on this Mac.

1. Read its README. If git or Python 3 is missing, tell me to run: xcode-select --install
2. Clone it into my home folder. If the folder already exists, stop and ask me.
3. Ask which agents I text and how each is named in Messages. Keep only those in chats.json.
4. Ask if I want voice typing (a 574 MB download). Only if I say yes, follow that section of the README.
5. Tell me how to do these myself, one at a time: open "Start Chats.command", allow Full Disk Access for Terminal,
   and load the extension folder in my browser.
6. Check that http://127.0.0.1:8764 answers.

Rules: don't read or send any messages. Don't use sudo, change privacy or security settings, or ask for Full Disk Access
for yourself. Ask before installing anything else.
```

### Or do it yourself
1. Get the code, then keep only your agents in `chats.json`. Each name must match the contact or group name in Messages.
   ```bash
   git clone https://github.com/Vedant2100/agents-chat.git
   ```
2. In System Settings > Privacy & Security > Full Disk Access, turn on **Terminal**, then quit and reopen it. The chats need this to
   read your messages. It covers everything you run in Terminal, so turn it off if you stop using this.
3. Double-click **Start Chats** and keep its window open. Open http://127.0.0.1:8764. The first time you send, click **Allow**.
4. For the sidebar, open `chrome://extensions` or `brave://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the
   `extension` folder. Its setup page checks that everything works.

To start with your Mac, add **Start Chats** in System Settings > General > Login Items.

**Updating:** run `git pull`, restart the chats, then click reload on the extension's card.

### Voice typing (optional)
Whisper turns speech into text on your Mac. It needs [Homebrew](https://brew.sh) and a 574 MB model:
```bash
brew install whisper-cpp
```
```bash
curl -L --create-dirs -o "$HOME/Library/Application Support/InstinctChat/models/ggml-large-v3-turbo-q5_0.bin" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
```
Allow the microphone on the extension's setup page. ChatGPT, Claude and Muse use their own dictation.

### If something is wrong
| You see | Do this |
|---|---|
| "The chats aren't running" | Open **Start Chats** again |
| "macOS blocked access to your Messages" | Turn on Full Disk Access for Terminal, then quit and reopen it |
| "Couldn't find a conversation" | Fix the name in `chats.json`, or set `"handle"` to the number or email, then restart the chats |
| The microphone is blocked | Right-click the Agents icon, choose **Options** and follow the Microphone line |

## Using it
- **List:** drag to reorder. Drag to the bottom, or right-click, to set something aside. **⌘B** hides the list, **⌘/** shows the shortcuts.
- **Red dot:** that agent asked something you haven't answered.
- **↑ ↓** move through the list while the message box is empty.
- **Queue:** if the agent hasn't replied yet, Enter holds your message until it does. **⌘Enter** sends now.
- **`@poke …`** or **`@all …`** sends to other agents from any chat.
- **Highlight** part of a message to reply to it. On any web page, highlight, right-click and choose **Ask an agent**.
- **Files:** paste, drop or use **+** in the message box. Copies stay in `~/Pictures/Chat Uploads`.
- **Groups:** **+** in the list makes a real iMessage group. Messages opens with everyone filled in; press send there once.
- **Notes** (sidebar only): **+** adds one. Swipe or press **← →** to turn pages, **Esc** for the titles. They stay in this browser, and
  **removing the extension deletes them**.

**More agents:** add an entry to `chats.json` and restart the chats. `"theme"` is `scarlet`, `turquoise`, `violet`, `blue` or `orange`;
`"icon"` names a pair of files in `icons/`.

## Privacy
- The chats are served to this Mac only (`127.0.0.1`), with no account or cloud. Your messages are read, never changed, and sent through
  the Messages app.
- ChatGPT, Claude and Muse are the real sites, with your own sign-in. Sign in from a tab. They tell browsers not to show them inside
  another page; the extension lifts that in the sidebar only, by removing two of their security headers (`X-Frame-Options` and
  `Content-Security-Policy`). Artifacts keep their policy, less the line about who may show them. Tabs are untouched.
- The extension saves and sends nothing from those sites, and sees only the text you choose with **Ask an agent**.

## Mac app
`mac/build.sh <folder>` builds `Agents.app`, the same page in its own window. **⌥⌘A** shows or hides it.
