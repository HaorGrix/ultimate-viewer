#!/bin/bash
# Runs one command while holding a machine-wide lock, so heavy test runs never overlap.
# Usage: scripts/with-heavy-lock.sh <command> [args...]
LOCK=/private/tmp/uv-heavy.lock
STALE_MINUTES=90
until mkdir "$LOCK" 2>/dev/null; do
  if [ -d "$LOCK" ] && [ -n "$(find "$LOCK" -maxdepth 0 -mmin +$STALE_MINUTES 2>/dev/null)" ]; then
    rmdir "$LOCK" 2>/dev/null
  fi
  sleep 15
done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT INT TERM
"$@"
