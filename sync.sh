#!/bin/sh
# Copies mods/revue/ into Herdr while you work; Herdr reloads the mod at once.
# Mirrors the source: files gone from the repo go from the install too. The
# editor type files (.d.ts) and jsconfig.json are Herdr's own and stay put.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
dest="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/revue"
mkdir -p "$dest"
(cd "$here/mods/revue" && find . -type f \( -name '*.js' -o -name '*.json' -o -name '*.svg' \) ! -name 'jsconfig.json' -print) | while IFS= read -r f; do
  mkdir -p "$dest/$(dirname "$f")"
  cp "$here/mods/revue/$f" "$dest/$f"
done
(cd "$dest" && find . -type f \( -name '*.js' -o -name '*.json' -o -name '*.svg' \) ! -name 'jsconfig.json' -print) | while IFS= read -r f; do
  [ -f "$here/mods/revue/$f" ] || rm -f "$dest/$f"
done
echo "Synced to $dest"
