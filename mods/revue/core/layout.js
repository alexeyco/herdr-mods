// core/layout.js: pure presentation math for the diff column. No Herdr, no
// gpui: the view passes the measured pane width and the person's code size.
import { wrappedLines } from "./diff.js";

// Monospace char advance as a fraction of the code size.
export const CHAR_W = 0.62;

// The wrap column in characters: the pane width minus the two gutters
// (2.8x each), the comment lane (1x) and the row padding, at the advance.
export function wrapChars(paneW, cs) {
  const cellW = paneW - (cs * 5.6 + cs + 16);
  return Math.max(20, Math.floor(cellW / (cs * CHAR_W)));
}

// A row's height: one pitch unwrapped, whole pitches of word-wrap lines
// wrapped, so the rhythm stays identical in both modes.
export function rowHeightFor(wrap, kind, text, chars, rowH) {
  if (!wrap || kind !== "line") return rowH;
  return wrappedLines(text, chars) * rowH;
}