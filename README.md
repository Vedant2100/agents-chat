# agents-chat

Your iMessage agents on one page and in your browser's sidebar, next to ChatGPT, Claude, Muse and your notes. Runs only on your Mac.

## Setup
You need a Mac signed in to iMessage, a conversation already started with each agent, and Chrome, Brave or another Chromium browser.

**Let your AI do it.** Paste this into Claude Code, Codex or similar:

```text
Set up https://github.com/Vedant2100/agents-chat on this Mac by following its README.
Clone it into my home folder; if it's already there, stop and ask.
Copy chats.example.json to chats.json. Ask which agents I text and their exact names in Messages, and list only those.
Ask before installing anything, including voice typing. Walk me through steps 2 to 4 myself, one at a time.
Don't read or send messages, use sudo, change privacy settings, or ask for Full Disk Access for yourself.
```

**Or by hand:**
1. Get the code:
   ```bash
   git clone https://github.com/Vedant2100/agents-chat.git && cd agents-chat && cp chats.example.json chats.json
   ```
   Then edit `chats.json`: keep the agents you text and add any others, named as they are in Messages. `"theme"` is `scarlet`,
   `turquoise`, `violet`, `blue` or `orange`. Your list stays on your Mac; updates don't touch it.
2. In System Settings > Privacy & Security > Full Disk Access, turn on **Terminal** and reopen it. This lets anything you run in
   Terminal read your files, so turn it off if you stop using this.
3. Double-click **Start Chats**, keep its window open, and go to http://127.0.0.1:8764.
4. For the sidebar, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension` folder.

To update: `git pull`, restart the chats, and reload the extension.

### Voice typing (optional)
Runs on your Mac with Whisper. Needs [Homebrew](https://brew.sh) and a 574 MB download.
```bash
brew install whisper-cpp
```
```bash
curl -L --create-dirs -o "$HOME/Library/Application Support/InstinctChat/models/ggml-large-v3-turbo-q5_0.bin" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
```

### If something is wrong
Right-click the extension's icon and choose **Options** to see what is missing. If an agent isn't found, fix its name in `chats.json` or
set `"handle"` to its number or email, then restart the chats.

## Good to know
- A red dot means an agent asked you something. **⌘/** shows the shortcuts and the light or dark setting.
- Enter waits for the agent to reply before sending your next message. **⌘Enter** sends now; in an empty box, it sends everything waiting.
- Drag the list to reorder it. Right-click something to set it aside.
- On any page, highlight text, right-click and choose **Ask an agent**.
- The arrow at the bottom of the list exports the open chat as a file. The one in the notes exports them all.
- Notes are kept on your Mac, so every browser with the extension shows the same ones, and removing it doesn't delete them.

## Privacy
The chats are served to this Mac only, with no account or cloud. To show ChatGPT, Claude and Muse in the sidebar, the extension removes two
of their security headers there (`X-Frame-Options` and `Content-Security-Policy`). Normal tabs keep both. It saves and sends nothing from
those sites.
