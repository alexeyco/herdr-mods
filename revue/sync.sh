#!/bin/sh
# Copies mods/revue/ into Herdr while you work; Herdr reloads the mod at once.
# Mirrors the source: files gone from the repo go from the install too. The
# editor type files (.d.ts) and jsconfig.json are Herdr's own and stay put.
# The installed mod.json's `settings` are the person's: keep them across syncs.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
dest="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/revue"
mkdir -p "$dest"
(cd "$here/mods/revue" && find . -type f \( -name '*.js' -o -name '*.json' -o -name '*.svg' \) ! -name 'jsconfig.json' ! -name 'mod.json' -print) | while IFS= read -r f; do
  mkdir -p "$dest/$(dirname "$f")"
  cp "$here/mods/revue/$f" "$dest/$f"
done
# mod.json: take the repo's, but carry over the installed `settings` if present.
node -e '
  const fs = require("fs");
  const [src, dst] = process.argv.slice(1);
  const next = JSON.parse(fs.readFileSync(src, "utf8"));
  let cur = null;
  try { cur = JSON.parse(fs.readFileSync(dst, "utf8")); } catch {}
  if (cur && cur.settings !== undefined) next.settings = cur.settings;
  fs.writeFileSync(dst, JSON.stringify(next, null, 2) + "\n");
' "$here/mods/revue/mod.json" "$dest/mod.json"
(cd "$dest" && find . -type f \( -name '*.js' -o -name '*.json' -o -name '*.svg' \) ! -name 'jsconfig.json' -print) | while IFS= read -r f; do
  [ -f "$here/mods/revue/$f" ] || rm -f "$dest/$f"
done
echo "Synced to $dest"