#!/bin/bash
# Runs one command while holding a machine-wide lock, so heavy test runs never overlap.
# The lock records its holder's pid and is only broken when that process is gone.
# Usage: scripts/with-heavy-lock.sh <command> [args...]
LOCK=/private/tmp/uv-heavy.lock
until mkdir "$LOCK" 2>/dev/null; do
  holder=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    rm -f "$LOCK/pid"; rmdir "$LOCK" 2>/dev/null
  elif [ -z "$holder" ] && [ -n "$(find "$LOCK" -maxdepth 0 -mmin +3 2>/dev/null)" ]; then
    rmdir "$LOCK" 2>/dev/null
  fi
  sleep 15
done
echo $$ > "$LOCK/pid"
trap 'rm -f "$LOCK/pid"; rmdir "$LOCK" 2>/dev/null' EXIT INT TERM
"$@"
