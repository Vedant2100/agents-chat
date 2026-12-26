#!/bin/bash
# Keeps every chat page in chats.json alive (all :8764, Instinct :8765, Pally :8766, Poke :8767, Gemini :8768, Hark :8769). Restarts the server if it stops.
cd "$(dirname "$0")" || exit 1
LOG="$HOME/Library/Logs/InstinctChat.log"
while true; do
  /usr/bin/python3 -I "$PWD/server.py" >> "$LOG" 2>&1
  echo "$(date) server exited ($?); restarting in 3s" >> "$LOG"
  sleep 3
done
