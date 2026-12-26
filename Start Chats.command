#!/bin/bash
# Double-click to run all chats (:8764), Instinct (:8765), Pally (:8766) and Poke (:8767) from Terminal. Keep the window open.
cd "$(dirname "$0")"
printf '\033]0;Chats (keep open)\007'
echo "All: http://127.0.0.1:8764   Instinct: http://127.0.0.1:8765   Pally: http://127.0.0.1:8766   Poke: http://127.0.0.1:8767"
while true; do
  /usr/bin/python3 -I server.py
  echo "$(date '+%H:%M:%S') server stopped (exit $?); restarting in 3s..."
  sleep 3
done
