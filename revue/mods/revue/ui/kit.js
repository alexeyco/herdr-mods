// ui/kit.js: the design kit. Sizes and type measured from Herdr's shipped
// mods; colours come from theme() so the mod follows the person's theme.
// theme() and settings() are presentation inputs, the way cx.theme() is in a
// GPUI app — reading them here is the documented exception to "only adapters
// talk to Herdr"; gateway I/O stays in adapters/.
import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, settings } from "herdr";
import { fileIcon, isLight } from "../core/file-icons.js";

export const ROW_H = 24;
export const TREE_ROW_H = 26;
// Code metrics: the person's terminal font and size, rows at 1.5x the code
// size, gutters at 2.8x; the char advance lives in core/layout.js.
export const codeFont = () => settings().font_family ?? "JetBrains Mono";
export const codeSize = () => settings().font_size ?? 14;
export const rowHeight = () => Math.round(codeSize() * 1.5);
export const TEXT = 13;
export const SMALL = 11;
export const TREE_W = 280;
export const RADIUS = 6;

// One row of a list: fixed height, selected background. No handlers here:
// virtual list renderers forbid them; clicks come through on_item_click.
// Plain (non-virtual) lists may chain their own on_click onto the result.
export function row(id, selected) {
  return h_flex()
    .id(id)
    .h(ROW_H)
    .flex_none()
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
// quiet otherwise. Native controls keep the arrow cursor; the hand is for
// links. Hover is a cue, never the only one; active gives press feedback.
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
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .active((s) => s.bg(t.selected))
    .on_click(onClick)
    .child(label)
    .when(Boolean(key), (el) => el.tooltip(`Key: ${key}`));
}

// An icon-only toggle with its key in a keycap, for tight sub-headers.
export function segmentIcon(name, active, onClick, key, title, disabled = false) {
  const t = theme();
  return h_flex()
    .id(`seg-${name}`)
    .h(20)
    .flex_none()
    .px(5)
    .gap(4)
    .items_center()
    .rounded(4)
    .text_color(active && !disabled ? t.foreground : t.dim)
    .when(active && !disabled, (el) => el.bg(t.selected))
    .when(disabled, (el) => el.opacity(0.5))
    .when(!disabled, (el) => el
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .active((s) => s.bg(t.selected)))
    .on_click(onClick)
    .child(Icon(name, 12))
    .tooltip(disabled ? `${title} — unstaged mode only` : `${title} — key ${key}`);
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

// The panel every popup draws on; the caller wraps it in a scrim. The body
// a popup scrolls is its own region (overflow_y_scrollbar), so the panel
// never grows past max_h and the footer stays put.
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
  return div().flex_none().text_size(TEXT).font_semibold().text_color(t.foreground).child(text);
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
export const tint = (c, a) => {
  if (typeof c !== "string") return c;
  const short = /^#([0-9a-f]{3})$/i.exec(c);
  const hex = short ? "#" + [...short[1]].map((ch) => ch + ch).join("") : c;
  return hex.length === 7 ? hex + a : hex;
};
export const diffTint = (c) => tint(c, "26");

export function scrim() {
  return div().absolute().inset_0().flex().items_center().justify_center().bg(SCRIM);
}

// A commit/cancel button, as Herdr's shipped mods draw them. `solid` is the
// decision's commit; `raised` is the quiet alternative. `small` is the compact
// tier for quiet inline surfaces, like the error panel.
export function button(id, label, kind, onClick, small = false) {
  const t = theme();
  const bg = kind === "solid" ? t.solid : t.raised;
  const fg = kind === "solid" ? t.solid_foreground : t.foreground;
  return h_flex()
    .id(id)
    .h(small ? 26 : 32)
    .px(small ? 10 : 14)
    .items_center()
    .rounded(small ? 6 : 8)
    .when(small, (el) => el.text_size(12))
    .border(1)
    .border_color(kind === "solid" ? bg : t.input)
    .bg(bg)
    .text_color(fg)
    .hover((s) => s.opacity(0.88))
    .active((s) => s.opacity(0.75))
    .on_click(onClick)
    .child(label);
}
