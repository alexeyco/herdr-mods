// views/ui.js: the design kit. Sizes and type measured from Herdr's shipped
// mods; colours come from theme() so the mod follows the person's theme.
import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, settings } from "herdr";
import { fileIcon, isLight } from "../core/file-icons.js";

export const ROW_H = 24;
export const TREE_ROW_H = 26;
// Code metrics: the person's terminal font and size, rows at 1.5x the code
// size, gutters at 3.5x, char advance 0.62x.
export const codeFont = () => settings().font_family ?? "JetBrains Mono";
export const codeSize = () => settings().font_size ?? 14;
export const rowHeight = () => Math.round(codeSize() * 1.5);
export const CHAR_W = 0.62;
export const TEXT = 13;
export const SMALL = 11;
export const TREE_W = 280;
export const RADIUS = 6;

// One row of a list: fixed height, selected background. No handlers: virtual
// list renderers forbid them; clicks come through on_item_click.
export function row(id, selected) {
  return h_flex()
    .id(id)
    .h(ROW_H)
    .px(8)
    .gap(6)
    .items_center()
    .when(selected, (el) => el.bg(theme().selected));
}

// A small status badge (git mark, counts).
export function badge(text, color) {
  const t = theme();
  return div()
    .text_size(SMALL)
    .text_color(color ?? t.dim)
    .child(text);
}

// The filter switcher: 20px tall, caption type, selected fill when active,
// quiet otherwise.
export function segment(label, active, onClick, key) {
  const t = theme();
  return h_flex()
    .id(`seg-${label}`)
    .h(20)
    .flex_none()
    .px(5)
    .gap(4)
    .items_center()
    .rounded(4)
    .text_size(11)
    .text_color(active ? t.foreground : t.dim)
    .when(active, (el) => el.bg(t.selected))
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click(onClick)
    .child(label)
    .when(Boolean(key), (el) => el.tooltip(`Key: ${key}`));
}

// An icon-only toggle with its key in a keycap, for tight sub-headers.
export function segmentIcon(name, active, onClick, key, title) {
  const t = theme();
  return h_flex()
    .id(`seg-${name}`)
    .h(20)
    .flex_none()
    .px(5)
    .gap(4)
    .items_center()
    .rounded(4)
    .text_color(active ? t.foreground : t.dim)
    .when(active, (el) => el.bg(t.selected))
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click(onClick)
    .child(Icon(name, 12))
    .tooltip(`${title} — key ${key}`);
}

// A pressable key, drawn as the example mod draws them: raised, bordered,
// 18px tall, semibold caption.
export function keycap(text) {
  const t = theme();
  return div()
    .px(5)
    .h(18)
    .flex()
    .items_center()
    .justify_center()
    .rounded(4)
    .bg(t.raised)
    .border(1)
    .border_color(t.border)
    .text_size(11)
    .font_semibold()
    .text_color(t.foreground)
    .child(text);
}

// The panel every popup draws on; the caller wraps it in a scrim.
export function popupPanel(width) {
  const t = theme();
  return v_flex()
    .w(width)
    .max_h(480)
    .bg(t.popover)
    .border(1)
    .border_color(t.border)
    .rounded(8)
    .p(10)
    .gap(6);
}

export function popupTitle(text) {
  const t = theme();
  return div().text_size(TEXT).font_semibold().text_color(t.foreground).child(text);
}

export function hint(text) {
  const t = theme();
  return div().text_size(SMALL).text_color(t.dim).child(text);
}

// The mod's own comment icon, tinted like Herdr's shipped icons.
export const commentIcon = (size = 14) =>
  svg("mods/revue/icons/comment.svg").size(size).flex_none();

// Tree icons: a 14px chevron slot, then the file or folder icon — Better
// Icons' full-colour one when installed, else ours.
export const Icon = (name, size = 14) =>
  svg(`mods/revue/icons/${name}.svg`).size(size).flex_none();

export function Chevron(open) {
  const t = theme();
  return div()
    .w(14)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .text_color(t.dim)
    .child(Icon(open ? "chevron-down" : "chevron-right", 12));
}

export function FileIcon({ icons, path, dir = false, open = false, color, t, size = 14 }) {
  const picture = fileIcon(icons, path, { dir, open, light: isLight(t.background) });
  return picture ? image(picture).size(size).flex_none() : Icon(dir ? "folder" : "file", size).text_color(color);
}

// Product tokens. The scrim is the one audited raw color: a neutral dim that
// must read the same over any theme. The diff tint derives from the theme's
// own line colors: there the color is the data (added/deleted), which the
// design guides allow.
export const SCRIM = "#00000066";
export const tint = (c, a) => (c?.length === 7 ? c + a : c);
export const diffTint = (c) => tint(c, "26");

export function scrim() {
  return div().absolute().inset_0().flex().items_center().justify_center().bg(SCRIM);
}

// A commit/cancel button, as Herdr's shipped confirm mod draws them.
export function button(id, label, kind, onClick) {
  const t = theme();
  const bg = kind === "solid" ? t.solid : t.raised;
  const fg = kind === "solid" ? t.solid_foreground : t.foreground;
  return h_flex()
    .id(id)
    .h(32)
    .px(14)
    .items_center()
    .rounded(8)
    .border(1)
    .border_color(kind === "solid" ? bg : t.input)
    .bg(bg)
    .text_color(fg)
    .cursor_pointer()
    .hover((s) => s.opacity(0.88))
    .on_click(onClick)
    .child(label);
}
