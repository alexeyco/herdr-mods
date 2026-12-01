// core/layout.js: pure presentation math for the diff column. No Herdr, no
// gpui: the view passes the measured pane width and the person's code size.
import { wrappedLines } from "./diff.js";

// Monospace char advance as a fraction of the code size.
export const CHAR_W = 0.62;
// The diff row's fixed lanes, shared by measurement and rendering: two
// number gutters (2.8x each), the comment lane (1x), and the gap between the
// columns of codeCell, in pixels. One owner: what wrapChars subtracts is
// exactly what codeCell renders.
export const GUTTER_W = 2.8;
export const LANE_W = 1;
export const CELL_GAP = 8;
// The inline comment editor row's height: one owner for the slot the edit
// window reserves (editWindowRange) and the row the view draws.
export const EDITOR_ROW_H = 34;

// Where the code text starts in a row: everything left of it — the lanes and
// the gaps between them. Comment rows indent to this same line.
export function textStart(cs, lineNumbers) {
  return lineNumbers
    ? cs * (GUTTER_W * 2 + LANE_W) + CELL_GAP * 3
    : cs * LANE_W + CELL_GAP;
}

// The wrap column in characters: the pane width minus everything left of the
// text, at the advance.
export function wrapChars(paneW, cs, lineNumbers) {
  return Math.max(20, Math.floor((paneW - textStart(cs, lineNumbers)) / (cs * CHAR_W)));
}

// A row's height: one pitch unwrapped, whole pitches of word-wrap lines
// wrapped, so the rhythm stays identical in both modes.
export function rowHeightFor(wrap, kind, text, chars, rowH) {
  if (!wrap || kind !== "line") return rowH;
  return wrappedLines(text, chars) * rowH;
}

// The plain window the diff shows while editing: it starts at the row
// currently on top (so opening the editor never moves the view) and runs
// far enough to cover the viewport plus the editor slot. `at` is the target
// row, or -1 when the target is not a visible line (file-level note).
export function editWindowRange(rows, target, selected, off, vp, heights, rowH) {
  const hAt = (i) => (Array.isArray(heights) ? heights[i] : heights);
  const at = target.file === selected
    ? rows.findIndex((r) => r.kind === "line"
      && (r.type === "-" ? r.oldLine : r.newLine) === target.line
      && (r.type === target.type || target.type === " "))
    : -1;
  let from = 0;
  let acc = 0;
  while (from < rows.length && acc + hAt(from) <= off) { acc += hAt(from); from++; }
  const need = (off - acc) + vp + rowH * 2 + EDITOR_ROW_H;
  let to = from;
  let sum = 0;
  while (to < rows.length && sum < need) { sum += hAt(to); to++; }
  if (at >= to) to = Math.min(rows.length, at + 2);
  return { from, to, at };
}

// Home-relative path for display: /Users/x/… and /home/x/… read as ~/…
export function shortPath(p) {
  return (p ?? "").replace(/^\/(Users|home)\/[^/]+/, "~");
}