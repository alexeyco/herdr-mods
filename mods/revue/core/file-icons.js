// core/file-icons.js: Revue's own rules for picking a file's or folder's icon
// from Better Icons' table, when that mod is installed. A name beats its
// extensions, the longest extension wins, folders fall back to the table's
// folder icon and open folders to its open variant. Pure: the loaders that
// talk to Herdr live in adapters/file-icons.js.

export const PACK = "mods/better-icons";

// Herdr's settings say nothing of light or dark, so a theme counts as light
// when its background is.
export function isLight(background) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(background ?? "")?.[1];
  if (!hex) return false;
  const [r, g, b] = hex.length === 3 ? [...hex].map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 128;
}

export function fileIcon(table, path, { dir = false, open = false, light = false } = {}) {
  if (!table) return null;
  const name = (path ?? "").toLowerCase().split("/").filter(Boolean).pop() ?? "";
  const pick = (kind, key) => (light ? table.light?.[kind]?.[key] : undefined) ?? table[kind]?.[key];
  const names = dir ? "folderNames" : "fileNames";
  let icon = pick(names, name);
  if (!icon && !dir) {
    const dots = name.split(".");
    for (let i = 1; i < dots.length && !icon; i++) icon = pick("fileExtensions", dots.slice(i).join("."));
  }
  icon ??= dir ? table.folder : table.file;
  if (dir && open) icon = table.open?.[icon] ?? icon;
  return `${PACK}/icons/${icon}.svg`;
}
