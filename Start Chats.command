#!/bin/bash
# Double-click to run all chats (:8764), Instinct (:8765), Pally (:8766), Poke (:8767), Gemini (:8768) and Hark (:8769) from Terminal. Keep the window open.
cd "$(dirname "$0")"
printf '\033]0;Chats (keep open)\007'
echo "All: http://127.0.0.1:8764   Instinct: http://127.0.0.1:8765   Pally: http://127.0.0.1:8766   Poke: http://127.0.0.1:8767   Gemini: http://127.0.0.1:8768   Hark: http://127.0.0.1:8769"
while true; do
  /usr/bin/python3 -I server.py
  echo "$(date '+%H:%M:%S') server stopped (exit $?); restarting in 3s..."
  sleep 3
done
