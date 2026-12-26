#!/bin/bash
# Keeps the chats running at http://127.0.0.1:8764. Restarts the server if it stops.
cd "$(dirname "$0")" || exit 1
LOG="$HOME/Library/Logs/InstinctChat.log"
while true; do
  /usr/bin/python3 -I "$PWD/server.py" >> "$LOG" 2>&1
  echo "$(date) server exited ($?); restarting in 3s" >> "$LOG"
  sleep 3
done
