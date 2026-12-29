#!/usr/bin/env python3
"""Local web pages for iMessage conversations (Instinct, Pally, ...).

One process serves every chat listed in chats.json, on one page.
Reads ~/Library/Messages/chat.db (read-only), sends text and files through the
Messages app via AppleScript, and uses your current macOS wallpaper as the page
background. Listens on 127.0.0.1 only. No accounts, no cloud, stdlib only.
"""
import glob
import hashlib
import http.client
import json
import mimetypes
import os
import plistlib
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlparse

HOME = os.path.expanduser("~")
HERE = os.path.dirname(os.path.abspath(__file__))
SIDEBAR = "locmgokjcfhgkkdmaikmkpppmfgbalod"  # the id that "key" in extension/manifest.json gives the sidebar; no other page may embed the chats
DB = os.environ.get("INSTINCT_DB", f"{HOME}/Library/Messages/chat.db")
AB_GLOB = os.environ.get("INSTINCT_AB", f"{HOME}/Library/Application Support/AddressBook/**/*.abcddb")
DRY_RUN = os.environ.get("INSTINCT_DRYRUN") == "1"
ATT_ROOT = os.path.realpath(f"{HOME}/Library/Messages/Attachments")
# Messages reliably sends files that live under ~/Pictures; files elsewhere can fail silently.
UPLOAD_DIR = os.environ.get("CHAT_UPLOAD_DIR", f"{HOME}/Pictures/Chat Uploads")
STATE_DIR = os.environ.get("CHAT_STATE_DIR", f"{HOME}/Library/Application Support/InstinctChat")
QUEUE_QUIET = 8  # seconds without a new bubble before a reply counts as finished
CACHE = os.path.join(tempfile.gettempdir(), "instinct-chat-cache")
MAX_UPLOAD = 100 * 1024 * 1024
APPLE_EPOCH = 978307200
IMG_EXT = (".jpg", ".jpeg", ".png", ".heic", ".heif", ".avif", ".webp", ".gif", ".tif", ".tiff", ".bmp")


# ---------------------------------------------------------------- Messages db

def db():
    c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=5)
    c.row_factory = sqlite3.Row
    return c


def decode_body(blob):
    """Pull the plain string out of an attributedBody typedstream (macOS 13+ stores text here)."""
    if not blob:
        return None
    try:
        b = bytes(blob)
        i = b.find(b"NSString")
        if i < 0:
            return None
        b = b[i + 8:]
        j = b.find(b"+")
        if j < 0 or j > 8:
            return None
        b = b[j + 1:]
        n = b[0]
        if n == 0x81:
            n = int.from_bytes(b[1:3], "little"); s = b[3:3 + n]
        elif n == 0x82:
            n = int.from_bytes(b[1:5], "little"); s = b[5:5 + n]
        else:
            s = b[1:1 + n]
        return s.decode("utf-8", "replace")
    except Exception:
        return None


def norm(v):
    v = (v or "").strip().lower()
    if "@" in v:
        return ("e", v)
    d = re.sub(r"\D", "", v)
    return ("p", d[-10:]) if d else ("x", v)


def contacts():
    """handle-key -> (display name, aliases), from the local Contacts database."""
    out = {}
    for f in glob.glob(AB_GLOB, recursive=True):
        try:
            c = sqlite3.connect(f"file:{f}?mode=ro", uri=True, timeout=3)
            names = {}
            for pk, fn, ln, org, nick in c.execute(
                    "select Z_PK, ZFIRSTNAME, ZLASTNAME, ZORGANIZATION, ZNICKNAME from ZABCDRECORD"):
                n = " ".join(x for x in (fn, ln) if x) or org or nick
                if n:
                    names[pk] = (n, {x.lower() for x in (n, fn or "", org or "", nick or "") if x})
            for owner, v in c.execute("select ZOWNER, ZFULLNUMBER from ZABCDPHONENUMBER"):
                if owner in names and v:
                    out[norm(v)] = names[owner]
            for owner, v in c.execute("select ZOWNER, ZADDRESS from ZABCDEMAILADDRESS"):
                if owner in names and v:
                    out[norm(v)] = names[owner]
            c.close()
        except Exception:
            pass
    return out


def find_chats(name, force_handle=""):
    """Return (chat_rowids, send_guid, handle, title) for the named conversation, or None."""
    c = db()
    rows = [dict(r) for r in c.execute(
        """select c.ROWID id, c.guid, c.chat_identifier ident, c.display_name dn, c.style,
                  (select max(m.date) from chat_message_join j join message m on m.ROWID = j.message_id
                    where j.chat_id = c.ROWID) last
           from chat c""")]
    c.close()
    want = name.lower()
    if force_handle:
        k = norm(force_handle)
        hits = [r for r in rows if norm(r["ident"]) == k]
    else:
        hits = [r for r in rows if (r["dn"] or "").lower() == want]
        if not hits:
            book = contacts()
            keys = {k for k, (n, aliases) in book.items() if want in aliases}
            hits = [r for r in rows if r["style"] != 43 and norm(r["ident"]) in keys]
    if not hits:
        return None
    hits.sort(key=lambda r: r["last"] or 0, reverse=True)
    top = hits[0]
    return [r["id"] for r in hits], top["guid"], top["ident"], top["dn"] or name


def find_group(keys, guid=None):
    """Like find_chats, for the group with this guid, or else the latest one with exactly these people."""
    c = db()
    try:
        rows = c.execute(
            """select c.ROWID id, c.guid, c.chat_identifier ident, c.display_name dn,
                      (select max(m.date) from chat_message_join j join message m on m.ROWID = j.message_id
                        where j.chat_id = c.ROWID) last
               from chat c where c.style = 43""").fetchall()
        people = {}
        for r in c.execute("select j.chat_id c, h.id from chat_handle_join j join handle h on h.ROWID = j.handle_id"):
            people.setdefault(r["c"], set()).add(norm(r["id"]))
    finally:
        c.close()
    hits = [r for r in rows if r["guid"] == guid] or [r for r in rows if people.get(r["id"]) == keys]
    if not hits:
        return None
    top = max(hits, key=lambda r: r["last"] or 0)
    return [r["id"] for r in rows if r["ident"] == top["ident"]], top["guid"], top["ident"], top["dn"]


def similar(name, limit=5):
    """Names of chats that contain name without matching it, to help set "handle" in chats.json."""
    c = db()
    rows = c.execute("select chat_identifier ident, display_name dn from chat").fetchall()
    c.close()
    book, want, out = contacts(), name.lower(), []
    for r in rows:
        who = r["dn"] or book.get(norm(r["ident"]), ("",))[0]
        if want in f'{who} {r["ident"]}'.lower():
            out.append(f'{who} ({r["ident"]})' if who else r["ident"])
    return sorted(set(out))[:limit]


def ts(d):
    if not d:
        return None
    d = d / 1e9 if d > 1e12 else d
    return int((d + APPLE_EPOCH) * 1000)


def messages(chat_ids, after=0, limit=300):
    c = db()
    q = ",".join("?" * len(chat_ids))
    rows = c.execute(
        f"""select m.ROWID id, m.text, m.attributedBody ab, m.is_from_me me, m.date d, m.error err,
                   m.date_read dr, m.is_delivered dl, m.associated_message_type amt,
                   m.balloon_bundle_id bb, m.item_type it, m.cache_has_attachments att, m.handle_id h
            from message m join chat_message_join j on j.message_id = m.ROWID
            where j.chat_id in ({q}) and m.ROWID > ?
            group by m.ROWID order by m.date desc limit ?""",
        (*chat_ids, after, limit)).fetchall()
    out = []
    for r in reversed(rows):
        if r["it"] not in (0, None) or (r["amt"] or 0) >= 2000:
            continue  # skip group events and tapback reactions
        text = r["text"] or decode_body(r["ab"]) or ""
        text = text.replace("￼", "").replace("�", "").strip()
        atts = []
        if r["att"]:
            for a in c.execute(
                    """select a.ROWID id, a.mime_type mt, a.transfer_name tn, a.filename fn
                       from attachment a join message_attachment_join x on x.attachment_id = a.ROWID
                       where x.message_id = ?""", (r["id"],)):
                if (a["tn"] or "").endswith(".pluginPayloadAttachment"):
                    continue
                mt = a["mt"] or mimetypes.guess_type(a["tn"] or "")[0] or ""
                atts.append({"id": a["id"], "mime": mt, "name": a["tn"] or "attachment"})
        if not text and not atts:
            continue
        out.append({"id": r["id"], "text": text, "me": bool(r["me"]), "t": ts(r["d"]),
                    "failed": bool(r["err"]), "read": bool(r["dr"]), "delivered": bool(r["dl"]),
                    "atts": atts, "h": r["h"]})
    c.close()
    return out


TAPBACKS = {2000: "❤️", 2001: "👍", 2002: "👎", 2003: "😂", 2004: "‼️", 2005: "❓"}


def reactions(chat_ids, limit=500):
    """Current reactions as {message id: [{"e": emoji, "me": bool}]}, from the latest ones in the chat."""
    c = db()
    try:
        cols = {r["name"] for r in c.execute("pragma table_info(message)")}
        emoji = "m.associated_message_emoji" if "associated_message_emoji" in cols else "null"
        rows = c.execute(
            f"""select m.associated_message_guid g, m.associated_message_type k, {emoji} e,
                       m.is_from_me me, m.handle_id h
                from message m join chat_message_join j on j.message_id = m.ROWID
                where j.chat_id in ({",".join("?" * len(chat_ids))})
                  and m.associated_message_type between 2000 and 3006
                group by m.ROWID order by m.date desc, m.ROWID desc limit ?""", (*chat_ids, limit)).fetchall()
        state = {}  # (target guid, who) -> (kind, emoji); a new reaction replaces that person's old one
        for r in reversed(rows):
            key = ((r["g"] or "").split("/")[-1].split(":")[-1], "me" if r["me"] else r["h"])
            kind = r["k"]
            if kind < 3000:
                e = r["e"] if kind == 2006 else TAPBACKS.get(kind)
                if e:
                    state.pop(key, None)
                    state[key] = (kind, e)
            elif key in state and state[key][0] == kind - 1000:
                del state[key]
        guids = list({g for g, _ in state})
        ids = {r["guid"]: r["id"] for r in c.execute(
            f"select ROWID id, guid from message where guid in ({','.join('?' * len(guids))})", guids)}
    finally:
        c.close()
    out = {}
    for (g, who), (_, e) in state.items():
        if g in ids:
            out.setdefault(ids[g], []).append({"e": e, "me": who == "me"})
    return out


def export(ch):
    """The whole conversation as Markdown. Attachments are listed by name."""
    ms, rx = messages(ch.chat[0], limit=-1), reactions(ch.chat[0], limit=-1)
    out, day = [f"# {ch.chat[3] or ch.name}", f"{len(ms)} messages, exported {time.strftime('%B %-d, %Y')}"], None
    for m in ms:
        t = time.localtime((m["t"] or 0) / 1000)
        if t[:3] != day:
            day = t[:3]
            out.append(time.strftime("## %A, %B %-d, %Y", t))
        who = "You" if m["me"] else ch.sender(m["h"])["name"] if ch.group else ch.name
        lines = [f"**{who}**, {time.strftime('%-I:%M %p', t)}" + (" (not sent)" if m["failed"] else "")]
        lines += [m["text"]] if m["text"] else []
        lines += [f"[Attachment: {a['name']}]" for a in m["atts"]]
        if m["id"] in rx:
            lines.append("Reactions: " + " ".join(r["e"] for r in rx[m["id"]]))
        out.append("\n\n".join(lines))
    return "\n\n".join(out) + "\n"


def newest_id():
    c = db()
    try:
        return c.execute("select coalesce(max(ROWID), 0) from message").fetchone()[0]
    finally:
        c.close()


def attachment_path(att_id):
    c = db()
    r = c.execute("select filename, mime_type from attachment where ROWID = ?", (att_id,)).fetchone()
    c.close()
    if not r or not r["filename"]:
        return None, None
    p = os.path.realpath(os.path.expanduser(r["filename"]))
    up = os.path.realpath(UPLOAD_DIR)
    if not (p.startswith(ATT_ROOT + os.sep) or p.startswith(up + os.sep)) or not os.path.isfile(p):
        return None, None
    mime = r["mime_type"] or mimetypes.guess_type(p)[0] or "application/octet-stream"
    if mime in ("image/heic", "image/heif") or p.lower().endswith((".heic", ".heif")):
        return to_jpeg(p, f"att-{att_id}")
    return p, mime


def to_jpeg(src, key):
    os.makedirs(CACHE, exist_ok=True)
    out = os.path.join(CACHE, f"{key}.jpg")
    if not os.path.exists(out) or os.path.getmtime(out) < os.path.getmtime(src):
        subprocess.run(["sips", "-s", "format", "jpeg", src, "--out", out], capture_output=True, timeout=60)
    return (out, "image/jpeg") if os.path.exists(out) else (None, None)


# ---------------------------------------------------------------- sending

SEND_CHAT = """on run argv
tell application "Messages" to send (item 1 of argv) to chat id (item 2 of argv)
end run"""
SEND_BUDDY = """on run argv
tell application "Messages"
set s to 1st account whose service type = iMessage
send (item 1 of argv) to participant (item 2 of argv) of s
end tell
end run"""
SEND_FILE_CHAT = """on run argv
set f to POSIX file (item 1 of argv)
tell application "Messages" to send f to chat id (item 2 of argv)
end run"""
SEND_FILE_BUDDY = """on run argv
set f to POSIX file (item 1 of argv)
tell application "Messages"
set s to 1st account whose service type = iMessage
send f to participant (item 2 of argv) of s
end tell
end run"""


def _osa(script_chat, script_buddy, payload, guid, handle):
    if DRY_RUN:
        return True, "dry run"
    r = subprocess.run(["osascript", "-e", script_chat, payload, guid], capture_output=True, text=True, timeout=60)
    if r.returncode == 0 or handle.startswith("chat"):  # a group has no single person to fall back to
        return r.returncode == 0, r.stderr.strip()
    r2 = subprocess.run(["osascript", "-e", script_buddy, payload, handle], capture_output=True, text=True, timeout=60)
    return r2.returncode == 0, (r2.stderr or r.stderr).strip()


def send_text(text, guid, handle):
    return _osa(SEND_CHAT, SEND_BUDDY, text, guid, handle)


def send_file(path, guid, handle):
    return _osa(SEND_FILE_CHAT, SEND_FILE_BUDDY, path, guid, handle)


def open_new_group(handles):
    """Open Messages on a new message to these people. macOS lets no app create a group, so the user presses send."""
    if DRY_RUN:
        return True
    url = f'imessage://open?addresses={",".join(quote(h, safe="@") for h in handles)}&body={quote("Hi everyone")}'
    return subprocess.run(["open", url], capture_output=True, timeout=30).returncode == 0


def safe_name(n):
    n = os.path.basename(unquote(n or "")).strip() or "file"
    n = re.sub(r"[^\w.\- ()]+", "_", n)[:120]
    return n.lstrip(".") or "file"


# ---------------------------------------------------------------- voice

WHISPER_MODEL = os.environ.get(
    "WHISPER_MODEL", f"{HOME}/Library/Application Support/InstinctChat/models/ggml-large-v3-turbo-q5_0.bin")
MAX_AUDIO = 25 * 1024 * 1024  # about 13 minutes of 16 kHz mono WAV
WHISPER_IDLE = 300  # unload the model (about 0.8 GB) after this many idle seconds


def whisper_bin():
    # The app launches with a minimal PATH, so check Homebrew's folders directly.
    for p in (os.environ.get("WHISPER_BIN"), shutil.which("whisper-server"),
              "/opt/homebrew/bin/whisper-server", "/usr/local/bin/whisper-server"):
        if p and os.access(p, os.X_OK):
            return p
    return None


def voice_missing():
    """What voice typing still needs, or None."""
    if not whisper_bin():
        return "whisper-cpp is not installed"
    if not os.path.isfile(WHISPER_MODEL):
        return "the speech model is not downloaded"
    return None


class _UnixHTTP(http.client.HTTPConnection):
    def __init__(self, path, timeout):
        super().__init__("localhost", timeout=timeout)
        self._path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self._path)


class Whisper:
    """Keeps whisper.cpp loaded while voice is in use. It listens on a private socket file, not a port."""

    def __init__(self):
        self.lock = threading.Lock()
        self.proc = self.dir = self.timer = None

    def _start(self):
        if self.proc and self.proc.poll() is None:
            return
        self._stop()
        exe, missing = whisper_bin(), voice_missing()
        if missing:
            raise RuntimeError(f"voice typing isn't set up: {missing} (see Voice typing in the README)")
        self.dir = tempfile.mkdtemp(prefix="chatvoice-")
        self.sock = os.path.join(self.dir, "w.sock")
        # The wrapper stops whisper when our end of stdin closes, even if this process is killed.
        self.proc = subprocess.Popen(
            ["/bin/sh", "-c", '"$@" </dev/null & p=$!; (while kill -0 $p; do sleep 1; done; kill $$) & '
                              'w=$!; trap "kill $p $w; exit" TERM; cat >/dev/null; kill $p $w', "sh",
             exe, "-m", WHISPER_MODEL, "--host", self.sock, "-l", "auto"],
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd=self.dir)
        end = time.time() + 60
        while time.time() < end and self.proc.poll() is None:
            try:
                c = _UnixHTTP(self.sock, 5)
                c.request("GET", "/health")
                ok = c.getresponse().status == 200
                c.close()
                if ok:
                    return
            except OSError:
                pass
            time.sleep(0.1)
        self._stop()
        raise RuntimeError("the speech engine did not start")

    def _stop(self):
        if self.proc:
            self.proc.stdin.close()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.terminate()
        if self.dir:
            shutil.rmtree(self.dir, ignore_errors=True)
        self.proc = self.dir = None

    def _idle(self):
        with self.lock:
            if time.time() - self.used >= WHISPER_IDLE - 1:
                self._stop()

    def _touch(self):
        self.used = time.time()
        if self.timer:
            self.timer.cancel()
        self.timer = threading.Timer(WHISPER_IDLE, self._idle)
        self.timer.daemon = True
        self.timer.start()

    def warm(self):
        with self.lock:
            self._start()
            self._touch()

    def transcribe(self, wav, live=False):
        """WAV bytes (16 kHz mono) -> text. live=True trades some accuracy for speed on short clips."""
        # The final pass keeps timestamps on: without them whisper can skip words in clips over 30 s.
        fields = {"response_format": "json", "no_timestamps": "true" if live else "false",
                  "language": "auto", "audio_ctx": "0"}
        if live:  # whisper hears 50 frames a second; use a window just longer than the clip
            fields["audio_ctx"] = str(min(1500, max(512, int(len(wav) / 32000 * 50) + 128)))
        cut = "chat-voice-boundary-7f3a91"
        body = b"".join(f'--{cut}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
                        for k, v in fields.items())
        body += (f'--{cut}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\n'
                 f'Content-Type: audio/wav\r\n\r\n').encode() + wav + f"\r\n--{cut}--\r\n".encode()
        with self.lock:
            self._start()
            c = _UnixHTTP(self.sock, 300)
            try:
                c.request("POST", "/inference", body, {"Content-Type": f"multipart/form-data; boundary={cut}"})
                d = json.loads(c.getresponse().read().decode("utf-8", "replace"))
            except (OSError, http.client.HTTPException):
                self._stop()  # start fresh next time
                raise RuntimeError("the speech engine stopped unexpectedly")
            finally:
                c.close()
                self._touch()
        if "text" not in d:
            raise RuntimeError(d.get("error") or "transcription failed")
        return " ".join(re.sub(r"\[[A-Z_ ]+\]", " ", d["text"]).split())  # drops e.g. [BLANK_AUDIO]


WHISPER = Whisper()


# ---------------------------------------------------------------- wallpaper

def _file_urls(obj, out):
    if isinstance(obj, dict):
        for v in obj.values():
            _file_urls(v, out)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            _file_urls(v, out)
    elif isinstance(obj, str) and obj.startswith("file://"):
        out.append(unquote(urlparse(obj).path))
    elif isinstance(obj, bytes):
        try:
            _file_urls(plistlib.loads(obj), out)
        except Exception:
            pass


def wallpaper_file():
    """Best guess at the current desktop picture. Returns a path or None."""
    env = os.environ.get("CHAT_WALLPAPER", "").strip()
    if env and os.path.isfile(os.path.expanduser(env)):
        return os.path.expanduser(env)
    # macOS 14+: the wallpaper store
    idx = f"{HOME}/Library/Application Support/com.apple.wallpaper/Store/Index.plist"
    try:
        with open(idx, "rb") as f:
            found = []
            _file_urls(plistlib.load(f), found)
        for p in found:
            if os.path.isfile(p) and p.lower().endswith(IMG_EXT):
                return p
    except Exception:
        pass
    # Older macOS / fallback: ask Finder-free System Events
    try:
        r = subprocess.run(["osascript", "-e", 'tell application "System Events" to get picture of current desktop'],
                           capture_output=True, text=True, timeout=10)
        p = r.stdout.strip()
        if r.returncode == 0 and os.path.isfile(p) and p.lower().endswith(IMG_EXT):
            return p
    except Exception:
        pass
    # Last resort: the user's own wallpaper folder
    for d in (f"{HOME}/Documents/Wallpaper", f"{HOME}/Pictures/Wallpaper"):
        for p in sorted(glob.glob(os.path.join(d, "*"))):
            if p.lower().endswith(IMG_EXT):
                return p
    return None


_WP = {"t": 0, "v": (None, None)}


def wallpaper():
    """(path, mime) for the browser, cached for 30s; HEIC/TIFF converted to JPEG."""
    if time.time() - _WP["t"] < 30:
        return _WP["v"]
    p = wallpaper_file()
    v = (None, None)
    if p:
        if p.lower().endswith((".heic", ".heif", ".tif", ".tiff", ".bmp")):
            v = to_jpeg(p, "wallpaper")
        else:
            v = (p, mimetypes.guess_type(p)[0] or ("image/avif" if p.lower().endswith(".avif") else "image/jpeg"))
    _WP.update(t=time.time(), v=v)
    return v


# ---------------------------------------------------------------- notes

def notes_db():
    """The sidebar's notes, in one place for every browser on this Mac. `with` it to save or roll back, then close it."""
    os.makedirs(STATE_DIR, exist_ok=True)
    p = os.path.join(STATE_DIR, "notes.db")
    os.close(os.open(p, os.O_RDWR | os.O_CREAT, 0o600))
    c = sqlite3.connect(p, timeout=10)
    c.execute("create table if not exists notes(id text primary key, at integer, text text)")
    c.execute("create table if not exists images(id text primary key, note text, at integer, type text, data blob)")
    return c


def notes_list(seen):
    """Every note with its images' ids, and a number that goes up with each change. Only the number if it is `seen`."""
    c = notes_db()
    try:
        c.execute("begin")  # one moment in time
        rev = c.execute("pragma user_version").fetchone()[0]
        if seen == str(rev):
            return {"rev": rev}
        images = {}
        for i, note in c.execute("select id, note from images order by at, id"):
            images.setdefault(note, []).append(i)
        return {"rev": rev, "notes": [{"id": i, "at": at, "text": text, "images": images.get(i, [])}
                                      for i, at, text in c.execute("select id, at, text from notes order by at, id")]}
    finally:
        c.close()


def notes_write(*statements):
    c = notes_db()
    try:
        with c:
            c.execute("begin immediate")
            for q, args in statements:
                c.execute(q, args)
            c.execute(f"pragma user_version = {c.execute('pragma user_version').fetchone()[0] + 1}")
    finally:
        c.close()


# ---------------------------------------------------------------- web

def save_private(path, data):
    os.makedirs(STATE_DIR, exist_ok=True)
    tmp = path + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        json.dump(data, f)
    os.replace(tmp, path)


def queue_path(cfg, name):
    """Until 1.10 each chat had its own port, and its queue was saved under that number."""
    old = cfg.get("port") or {"instinct": 8765, "pally": 8766, "poke": 8767, "gemini": 8768, "hark": 8769}.get(name)
    was, now = (os.path.join(STATE_DIR, f"queue-{k}.json") for k in (old, name))
    if old and os.path.isfile(was) and not os.path.exists(now):
        os.rename(was, now)
    return now


class Chat:
    group = False

    def __init__(self, cfg):
        self.name = cfg["name"]
        self.id = re.sub(r"[^a-z0-9]+", "-", self.name.lower()).strip("-")  # used in the page's URLs
        self.handle = (cfg.get("handle") or "").strip()
        self.theme = re.sub(r"[^a-z0-9-]", "", (cfg.get("theme") or "").lower())
        self.icon = re.sub(r"[^a-z0-9-]", "", (cfg.get("icon") or "").lower())
        self.chat = None
        self.error = None
        self.lock = threading.Lock()   # held while sending
        self.sent_mark = None          # newest message id just before our last send, until that send shows up
        self.qlock = threading.Lock()  # guards queue
        self.qpath = queue_path(cfg, self.id)
        self.queue = []
        try:
            with open(self.qpath) as f:
                self.queue = json.load(f)
        except (OSError, ValueError):
            pass
        for q in self.queue:
            if q.pop("sending", None):
                q["error"] = "The server stopped while sending this. Check the chat before sending it again."

    def deliver(self, fn, payload):
        """Send now. Call with self.lock held."""
        old = self.sent_mark
        try:
            self.sent_mark = newest_id()
        except sqlite3.Error:
            pass
        try:
            ok, err = fn(payload, self.chat[1], self.chat[2])
        except (OSError, subprocess.SubprocessError) as e:
            ok, err = False, str(e)
        if not ok:
            self.sent_mark = old
        return ok, err

    # -- queue: each message waits until the other side has replied, then goes out

    def _save_queue(self):
        save_private(self.qpath, self.queue)

    def queue_list(self):
        with self.qlock:
            return [dict(q) for q in self.queue]

    def queue_add(self, text):
        with self.qlock:
            self.queue.append({"id": uuid.uuid4().hex, "text": text})
            self._save_queue()

    def queue_remove(self, qid):
        with self.qlock:
            for q in self.queue:
                if q["id"] == qid and not q.get("sending"):
                    self.queue.remove(q)
                    self._save_queue()
                    return True
        return False

    def queue_move(self, qid, to):
        with self.qlock:
            for q in self.queue:
                if q["id"] == qid:
                    self.queue.remove(q)
                    self.queue.insert(max(0, to), q)
                    self._save_queue()
                    return True
        return False

    def queue_send(self, qid=None):
        """Send one queued message (default: the first). Call with self.lock held, so nothing sends twice."""
        with self.qlock:
            q = next((q for q in self.queue if qid in (None, q["id"])), None)
            if not q or (qid is None and q.get("error")):
                return False, "That message has already been sent."
            q.pop("error", None)
            q["sending"] = True
            self._save_queue()
        ok, err = self.deliver(send_text, q["text"])
        with self.qlock:
            q.pop("sending", None)
            if ok:
                self.queue.remove(q)
            else:
                q["error"] = err or "Messages refused to send"
            self._save_queue()
        return ok, None if ok else q["error"]

    def queue_send_all(self, ids):
        """Send these in order, without waiting for replies. Stops at the first that fails; any already gone are skipped."""
        with self.lock:
            for i in ids:
                with self.qlock:
                    if not any(q["id"] == i for q in self.queue):
                        continue
                ok, err = self.queue_send(i)
                if not ok:
                    return False, err
        return True, None

    def _replied(self):
        """Id of their message if it is the latest one in the chat, else None."""
        recent = messages(self.chat[0], limit=50)
        if self.sent_mark is not None:
            if not any(m["me"] and m["id"] > self.sent_mark for m in recent):
                return None  # our last send is not in the database yet
            self.sent_mark = None
        return recent[-1]["id"] if recent and not recent[-1]["me"] else None

    def run_queue(self):
        seen, since = None, 0
        while True:
            time.sleep(1)
            try:
                with self.qlock:
                    waiting = bool(self.queue) and not self.queue[0].get("error")
                if not waiting or not (self.chat or self.load()):
                    seen = None
                    continue
                with self.lock:
                    now = self._replied()
                    if now is None or now != seen:
                        seen, since = now, time.monotonic()
                        continue
                    if time.monotonic() - since < QUEUE_QUIET:
                        continue
                    self.queue_send()
                    seen = None
            except Exception as e:  # keep the queue alive, e.g. when the database is briefly locked
                print(f"{self.name}: queue: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
                time.sleep(5)

    def load(self):
        try:
            self.chat = find_chats(self.name, self.handle)
            self.error = None if self.chat else (
                f'Couldn\'t find a conversation with "{self.name}". Check the contact or group name in '
                f'chats.json, or set "handle" to its number or email.')
            if not self.chat and similar(self.name):
                self.error += " Close matches: " + ", ".join(similar(self.name)) + "."
        except sqlite3.Error:
            self.chat = None
            self.error = ("macOS blocked access to your Messages. In System Settings > Privacy & Security > "
                          "Full Disk Access, turn on the app that runs the chats (usually Terminal), then reopen it.")
        return self.chat


class Group(Chat):
    """A real iMessage group made from the page. It has no queue: agents may answer only when named."""
    group = True

    def __init__(self, members, guid=None):
        super().__init__({"name": ", ".join(m["name"] for m in members), "theme": "many"})
        self.members = members  # [{"name", "handle", "id": the agent's id, or "" for a person}]
        self.guid = guid        # known once the group exists, so it is still found after people join or leave
        self.by_key = {norm(m["handle"]): m for m in members}
        self.id = "group-" + hashlib.sha256(repr(sorted(self.by_key)).encode()).hexdigest()[:10]
        self.senders = {}

    def load(self):
        try:
            found = find_group(set(self.by_key), self.guid)
        except sqlite3.Error:
            self.chat, self.error = None, "Can't read Messages right now."
            return None
        self.chat = found and (*found[:3], found[3] or self.name)
        self.error = None if found else "Press send in Messages to start this group."
        return self.chat

    def sender(self, h):
        """{"name", "id"} for a handle's row id in the Messages database."""
        if h not in self.senders:
            c = db()
            r = c.execute("select id from handle where ROWID = ?", (h,)).fetchone()
            c.close()
            k = norm(r["id"]) if r else None
            m = self.by_key.get(k)
            self.senders[h] = {"name": m["name"] if m else contacts().get(k, (r["id"] if r else "Someone",))[0],
                               "id": m["id"] if m else ""}
        return self.senders[h]


class Groups:
    """The groups in the page, kept in groups.json."""

    def __init__(self, agents):
        self.agents = agents
        self.path = os.path.join(STATE_DIR, "groups.json")
        self.lock = threading.Lock()
        self.all = {}
        try:
            with open(self.path) as f:
                for g in json.load(f):
                    g = Group(g["members"], g.get("guid"))
                    self.all[g.id] = g
        except (OSError, ValueError, KeyError, TypeError):
            pass

    def save(self):
        save_private(self.path, [{"members": g.members, "guid": g.guid} for g in self.all.values()])

    def found(self, g):
        """Remember which conversation it is as soon as it exists."""
        if g.chat and g.guid != g.chat[1]:
            with self.lock:
                g.guid = g.chat[1]
                self.save()

    @staticmethod
    def can_join(agent):
        """Business accounts and conversations that are already groups cannot be added to one."""
        c = agent.chat or agent.load()
        return bool(c) and not c[2].startswith(("urn:", "chat"))

    def make(self, agent_ids, people):
        """(group, None) or (None, what is wrong). Opens Messages unless the group already exists."""
        members = [{"name": a.name, "handle": a.chat[2], "id": a.id}
                   for a in self.agents if a.id in agent_ids and self.can_join(a)]
        book = contacts() if people else {}
        for p in people:
            p = p.strip()
            if not re.fullmatch(r"[^@\s,&]+@[^@\s,&]+\.[^@\s,&]+", p):
                digits = re.sub(r"[\s().-]", "", p)
                if not re.fullmatch(r"\+?\d{7,15}", digits):
                    return None, f"{p[:60]} isn't a phone number or email."
                p = digits
            if norm(p) not in {norm(m["handle"]) for m in members}:
                members.append({"name": book.get(norm(p), (p,))[0], "handle": p, "id": ""})
        if not 2 <= len(members) <= 31:
            return None, "Pick at least two." if len(members) < 2 else "That's too many people for one group."
        g = Group(members)
        with self.lock:
            g = self.all.setdefault(g.id, g)
            self.save()
        if g.load():
            self.found(g)
        elif not open_new_group([m["handle"] for m in members]):
            self.remove(g)
            return None, "Messages didn't open. Try again."
        return g, None

    def remove(self, g):
        with self.lock:
            self.all.pop(g.id, None)
            self.save()


def make_handler(port, chats, groups, note=None):
    """The page with every chat at /, and each chat under /c/<id>/."""
    origins = (f"http://127.0.0.1:{port}", f"http://localhost:{port}")
    hosts = (f"127.0.0.1:{port}", f"localhost:{port}")
    by_id = {c.id: c for c in chats}

    class H(BaseHTTPRequestHandler):
        server_version = "InstinctChat"

        def log_message(self, *a):
            pass

        def _json(self, obj, code=200):
            b = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def _file(self, p, mime, cache="private, max-age=86400"):
            size = os.path.getsize(p)
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(size))
            self.send_header("Cache-Control", cache)
            self.end_headers()
            with open(p, "rb") as f:
                while True:
                    b = f.read(1 << 20)
                    if not b:
                        break
                    self.wfile.write(b)

        def _page(self, name, attrs=""):
            with open(os.path.join(HERE, name), "rb") as f:
                b = f.read().replace(b'<html lang="en">', f'<html lang="en"{attrs}>'.encode(), 1)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Security-Policy",
                             "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                             "script-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; "
                             f"frame-ancestors 'self' chrome-extension://{SIDEBAR}")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def _route(self, path):
            """(chat, path within that chat). The chat is None for the page itself."""
            m = re.match(r"/c/([a-z0-9-]+)(/.*)$", path)
            return (by_id.get(m[1]) or groups.all.get(m[1]), m[2]) if m else (None, path)

        def _group(self, g):
            return {"id": g.id, "name": g.chat[3] if g.chat or g.load() else g.name, "theme": g.theme,
                    "members": [{"name": m["name"], "id": m["id"]} for m in g.members]}

        def _ready(self):
            if not self.ch.chat:
                self.ch.load()
                if self.ch.group:
                    groups.found(self.ch)
            return self.ch.chat

        def _notes_get(self, u):
            if u.path == "/api/notes":
                return self._json(notes_list((parse_qs(u.query).get("rev") or [""])[0]))
            c = notes_db()
            try:
                r = c.execute("select type, data from images where id = ?", (u.path.rsplit("/", 1)[1],)).fetchone()
            finally:
                c.close()
            if not r:
                return self._json({"error": "not found"}, 404)
            self.send_response(200)
            self.send_header("Content-Type", r[0])
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")  # an SVG can hold scripts
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(r[1])))
            self.end_headers()
            self.wfile.write(r[1])

        def _notes_post(self, u):
            """/api/notes takes {id, at, text}, or {id, gone} for a note or an image. /api/notes/<image id>?note=&at= takes the image."""
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_UPLOAD:
                return self._json({"error": "too large (100 MB max)"}, 413)
            b = self.rfile.read(n)
            if len(b) != n:
                return self._json({"error": "upload interrupted"}, 400)
            try:
                if u.path == "/api/notes":
                    d = json.loads(b)
                    i = d["id"]
                    if d.get("gone"):
                        do = [("delete from notes where id = ?", (i,)), ("delete from images where id = ? or note = ?", (i, i))]
                    else:
                        do = [("insert or replace into notes values(?, ?, ?)", (i, int(d["at"]), str(d["text"])))]
                else:
                    q, i, t = parse_qs(u.query), u.path.rsplit("/", 1)[1], self.headers.get("Content-Type") or ""
                    if not re.fullmatch(r"image/[\w.+-]+", t):
                        raise ValueError
                    do = [("insert or replace into images values(?, ?, ?, ?, ?)", (i, q["note"][0], int(q["at"][0]), t, b))]
                if not re.fullmatch(r"[\w-]{1,64}", i):
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                return self._json({"error": "bad request"}, 400)
            notes_write(*do)
            return self._json({"ok": True})

        def _notes(self, how, u):
            try:
                return how(u)
            except (sqlite3.Error, OSError) as e:
                return self._json({"error": f"Can't reach your notes ({e})."}, 503)

        def do_GET(self):
            if self.headers.get("Host", "") not in hosts:
                return self._json({"error": "forbidden"}, 403)
            u = urlparse(self.path)
            ch, path = self._route(u.path)
            self.ch = ch
            if not ch:
                if re.match(r"/api/notes(/|$)", u.path):
                    return self._notes(self._notes_get, u)
                if u.path == "/":
                    return self._page("unified.html")
                if u.path == "/api/voice":
                    return self._json({"missing": voice_missing()})
                if u.path == "/api/chats":
                    return self._json({"chats": [{"id": c.id, "name": c.name, "theme": c.theme, "can": groups.can_join(c)}
                                                 for c in chats] + [self._group(g) for g in list(groups.all.values())],
                                       "note": note})
                return self._json({"error": "not found"}, 404)
            if path == "/":
                attrs = f' data-theme="{ch.theme}"' if ch.theme else ""
                attrs += " data-group" if ch.group else ""
                return self._page("index.html", attrs + f' data-hub="{ch.id}"')
            if path in ("/icon.svg", "/icon.png"):
                p = os.path.join(HERE, "icons", ch.icon + path[5:])
                if not ch.icon or not os.path.isfile(p):
                    return self._json({"error": "not found"}, 404)
                return self._file(p, "image/svg+xml" if p.endswith("svg") else "image/png", "no-cache")
            if path == "/api/chat":
                c = self._ready()
                return self._json({"ok": bool(c), "title": c[3] if c else ch.name, "error": ch.error})
            if path == "/api/messages":
                if not self._ready():
                    return self._json({"error": ch.error}, 503)
                after = int((parse_qs(u.query).get("after") or ["0"])[0] or 0)
                try:
                    ms = messages(ch.chat[0], after)
                    if ch.group:
                        for m in ms:
                            if not m["me"]:
                                m["from"] = ch.sender(m["h"])
                    return self._json({"messages": ms,
                                       "reactions": reactions(ch.chat[0])})
                except sqlite3.Error as e:
                    return self._json({"error": "Can't read Messages right now."}, 503)
            if path == "/api/export":
                if not self._ready():
                    return self._json({"error": ch.error}, 503)
                try:
                    b = export(ch).encode()
                except sqlite3.Error:
                    return self._json({"error": "Can't read Messages right now."}, 503)
                name = re.sub(r'[\\/:"\x00-\x1f]+', " ", ch.name).strip()[:80] + time.strftime(" %Y-%m-%d.md")
                self.send_response(200)
                self.send_header("Content-Type", "text/markdown; charset=utf-8")
                self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{quote(name)}")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                return self.wfile.write(b)
            if path == "/api/queue":
                return self._json({"items": ch.queue_list(), "controls": True})
            if path == "/att":
                try:
                    p, mime = attachment_path(int((parse_qs(u.query).get("id") or ["0"])[0]))
                except (ValueError, sqlite3.Error):
                    p = None
                if not p:
                    return self._json({"error": "not found"}, 404)
                return self._file(p, mime)
            if path == "/wallpaper":
                p, mime = wallpaper()
                if not p:
                    return self._json({"error": "no wallpaper"}, 404)
                return self._file(p, mime, "no-cache")
            self._json({"error": "not found"}, 404)

        def do_POST(self):
            origin = self.headers.get("Origin")
            u = urlparse(self.path)
            notes = re.match(r"/api/notes(/|$)", u.path)  # these come from the sidebar itself
            if (self.headers.get("Host", "") not in hosts or self.headers.get("X-Instinct") != "1"
                    or (origin and origin not in origins and not (notes and origin == f"chrome-extension://{SIDEBAR}"))):
                return self._json({"error": "forbidden"}, 403)
            if notes:
                return self._notes(self._notes_post, u)
            ch, path = self._route(u.path)
            self.ch = ch
            if not ch and u.path == "/api/groups":
                try:
                    d = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 100_000)))
                    g, err = groups.make([str(a) for a in d["agents"]], [str(p) for p in d["people"]])
                except (ValueError, KeyError, TypeError):
                    return self._json({"error": "bad request"}, 400)
                except (OSError, subprocess.SubprocessError) as e:
                    g, err = None, str(e)
                return self._json({"group": self._group(g)} if g else {"error": err}, 200 if g else 400)
            if not ch:
                return self._json({"error": "not found"}, 404)
            if path == "/api/remove" and ch.group:
                groups.remove(ch)
                return self._json({"ok": True})
            if path == "/api/voice-warm":
                try:
                    WHISPER.warm()
                except (RuntimeError, OSError) as e:
                    return self._json({"ok": False, "error": str(e)}, 500)
                return self._json({"ok": True})
            if path == "/api/transcribe":
                n = int(self.headers.get("Content-Length") or 0)
                if n <= 0:
                    return self._json({"error": "empty recording"}, 400)
                if n > MAX_AUDIO:
                    return self._json({"error": "recording too long"}, 413)
                wav = self.rfile.read(n)
                if len(wav) != n or wav[:4] != b"RIFF":
                    return self._json({"error": "bad recording"}, 400)
                try:
                    text = WHISPER.transcribe(wav, live=u.query == "live=1")
                except (RuntimeError, OSError, ValueError) as e:
                    return self._json({"ok": False, "error": str(e)}, 500)
                return self._json({"ok": True, "text": text})
            if path in ("/api/queue", "/api/queue/remove", "/api/queue/move", "/api/queue/send"):
                n = int(self.headers.get("Content-Length") or 0)
                try:
                    d = json.loads(self.rfile.read(min(n, 100_000)) or b"{}")
                except ValueError:
                    return self._json({"error": "bad request"}, 400)
                if path == "/api/queue/move":
                    to = d.get("to")
                    if not isinstance(to, int) or not ch.queue_move(d.get("id"), to):
                        return self._json({"ok": False, "error": "That message has already been sent."}, 409)
                    return self._json({"ok": True})
                if path == "/api/queue/send":
                    ids = d.get("ids")
                    if not (d.get("id") or isinstance(ids, list)) or not self._ready():
                        return self._json({"ok": False, "error": ch.error or "bad request"}, 400)
                    if ids:
                        ok, err = ch.queue_send_all(ids)
                        return self._json({"ok": ok, "error": err}, 200 if ok else 409)
                    with ch.lock:
                        ok, err = ch.queue_send(d["id"])
                    return self._json({"ok": ok, "error": err}, 200 if ok else 409)
                if path == "/api/queue/remove":
                    if not ch.queue_remove(d.get("id")):
                        return self._json({"ok": False, "error": "That message has already been sent."}, 409)
                    return self._json({"ok": True})
                text = (d.get("text") or "").strip()
                if not text:
                    return self._json({"error": "empty"}, 400)
                ch.queue_add(text)
                return self._json({"ok": True})
            if path not in ("/api/send", "/api/upload"):
                return self._json({"error": "not found"}, 404)
            if not self._ready():
                return self._json({"error": ch.error}, 503)
            n = int(self.headers.get("Content-Length") or 0)

            if path == "/api/send":
                try:
                    text = (json.loads(self.rfile.read(min(n, 100_000)) or b"{}").get("text") or "").strip()
                except json.JSONDecodeError:
                    return self._json({"error": "bad request"}, 400)
                if not text:
                    return self._json({"error": "empty"}, 400)
                with ch.lock:
                    ok, err = ch.deliver(send_text, text)
                return self._json({"ok": ok, "error": None if ok else (err or "Messages refused to send")},
                                  200 if ok else 502)

            # /api/upload: raw file body, name in X-Filename
            if n <= 0:
                return self._json({"error": "empty file"}, 400)
            if n > MAX_UPLOAD:
                return self._json({"error": "file too large (100 MB max)"}, 413)
            name = safe_name(self.headers.get("X-Filename"))
            if "." not in name:
                ext = mimetypes.guess_extension((self.headers.get("Content-Type") or "").split(";")[0]) or ""
                name += ext
            os.makedirs(UPLOAD_DIR, exist_ok=True)
            dest = os.path.join(UPLOAD_DIR, f"{time.strftime('%Y%m%d-%H%M%S')}-{name}")
            left = n
            with open(dest, "wb") as f:
                while left > 0:
                    b = self.rfile.read(min(left, 1 << 20))
                    if not b:
                        break
                    f.write(b)
                    left -= len(b)
            if left:
                return self._json({"error": "upload interrupted"}, 400)
            with ch.lock:
                ok, err = ch.deliver(send_file, dest)
            self._json({"ok": ok, "error": None if ok else (err or "Messages refused to send the file")},
                       200 if ok else 502)

    return H


CONFIG = os.environ.get("CHATS_CONFIG", os.path.join(HERE, "chats.json"))  # each person's own list, not in the repo


def load_config():
    """(port, agents, what is wrong or None)"""
    try:
        with open(CONFIG, encoding="utf-8") as f:
            d = json.load(f)
        agents = d.get("chats") or []
        if not all(isinstance(a["name"], str) and a["name"].strip() for a in agents):
            raise KeyError
        return (int(d.get("port") or d.get("unified") or 8764), agents,
                None if agents else "No agents yet. Add the ones you text to chats.json.")
    except FileNotFoundError:
        return 8764, [], "No agents yet. Copy chats.example.json to chats.json and keep the ones you text."
    except json.JSONDecodeError as e:
        return 8764, [], f"chats.json has a mistake near line {e.lineno}."
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return 8764, [], "chats.json has a mistake. Compare it with chats.example.json."


def changed():
    try:
        return os.stat(CONFIG).st_mtime_ns
    except OSError:
        return None


def run():
    """Serves until stopped. With no agents, returns None once chats.json changes, to start over with it."""
    was = changed()
    port, agents, note = load_config()
    try:  # first, so a second copy stops here and never sends from the queues
        srv = ThreadingHTTPServer(("127.0.0.1", port), None)
    except OSError as e:
        print(f"Port {port} is unavailable ({e}).")
        return 1
    chats = [Chat(cfg) for cfg in agents]
    for ch in chats:
        ch.load()
        threading.Thread(target=ch.run_queue, daemon=True).start()
        print(ch.name + (f"  (note: {ch.error})" if ch.error else ""))
    if note:
        print(note)

        def watch():
            while changed() == was:
                time.sleep(1)
            srv.shutdown()
        threading.Thread(target=watch, daemon=True).start()
    srv.RequestHandlerClass = make_handler(port, chats, Groups(chats), note)
    print(f"Running at http://127.0.0.1:{port}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        return 0
    finally:
        srv.server_close()


def main():
    while True:
        code = run()
        if code is not None:
            return code


if __name__ == "__main__":
    sys.exit(main())
