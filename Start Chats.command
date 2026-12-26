#!/bin/bash
# Double-click to run the chats from Terminal. Keep the window open.
cd "$(dirname "$0")"
printf '\033]0;Chats (keep open)\007'
echo "Open http://127.0.0.1:8764"
while true; do
  /usr/bin/python3 -I server.py
  echo "$(date '+%H:%M:%S') server stopped (exit $?); restarting in 3s..."
  sleep 3
done
