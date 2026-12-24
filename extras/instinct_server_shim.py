#!/usr/bin/env python3
"""Moved to ~/Downloads/imessage-pages. Instinct Chat.app runs this file; it now starts
the repo's server, which serves Instinct (:8765) and Pally (:8766) with uploads + wallpaper.
The previous version is saved next to this file as instinct_server.py.orig."""
import os, runpy, sys
REPO = os.path.expanduser("~/Downloads/imessage-pages")
sys.path.insert(0, REPO)
sys.argv = [os.path.join(REPO, "server.py")]
runpy.run_path(sys.argv[0], run_name="__main__")
