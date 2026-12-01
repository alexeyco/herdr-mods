// diff.js: parse unified git diffs into reviewable files. Pure logic, no
// Herdr calls; node --test covers it.

// `git diff --name-status -M -z` output: status\0path\0 pairs; renames and
// copies carry two paths (old, new). Returns path -> status letter.
export function parseNameStatus(raw) {
  const out = new Map();
  const parts = raw.split("\0").filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const status = parts[i];
    if (/^[RC]/.test(status)) {
      out.set(parts[i + 2], status[0]);
      i += 2;
    } else {
      out.set(parts[i + 1], status[0]);
      i += 1;
    }
  }
  return out;
}

// Unquote a git path: raw when unquoted, JSON when it parses, else git's octal
// byte escapes (control characters), which JSON cannot parse. The runner sets
// core.quotePath=false, so UTF-8 names arrive raw and only control chars quote.
function unquotePath(raw) {
  if (!raw.startsWith('"')) return raw;
  try {
    return JSON.parse(raw);
  } catch {
    const body = raw.slice(1, -1);
    const bytes = [];
    for (let i = 0; i < body.length; i++) {
      const octal = body.slice(i + 1, i + 4);
      if (body[i] === "\\" && /^[0-7]{3}$/.test(octal)) {
        bytes.push(parseInt(octal, 8));
        i += 3;
      } else {
        bytes.push(body.charCodeAt(i));
      }
    }
    return decodeUtf8(bytes);
  }
}

// The b/ side of a `diff --git a/… b/…` header. A fallback for chunks without
// ---/+++ markers (binary, mode-only): a path containing " b/" is ambiguous
// here, so markerPath is preferred whenever the markers exist.
function headerPath(header) {
  const m = / b\/(.+)$/.exec(header);
  return m ? unquotePath(m[1]) : null;
}

// The file path from the unambiguous ---/+++ markers: everything after
// `+++ b/` (or `--- a/` for a deleted file) is the path, so a " b/" inside the
// name cannot mislead the way it does the two-path diff --git header.
function markerPath(body) {
  let plus = null;
  let minus = null;
  for (const line of body.split("\n")) {
    if (line.startsWith("@@")) break;
    if (line.startsWith("+++ ")) plus = line.slice(4);
    else if (line.startsWith("--- ")) minus = line.slice(4);
  }
  const strip = (s, prefix) => {
    if (s === "/dev/null") return null;
    let raw = s.startsWith(prefix) ? s.slice(prefix.length) : s;
    if (raw.startsWith('"')) {
      const u = unquotePath(raw);
      raw = u.startsWith(prefix) ? u.slice(prefix.length) : u;
    }
    return unquotePath(raw);
  };
  if (plus != null) {
    const p = strip(plus, "b/");
    if (p != null) return p;
  }
  if (minus != null) {
    const p = strip(minus, "a/");
    if (p != null) return p;
  }
  return null;
}

// Git's octal escapes are UTF-8 bytes. Decoded here rather than through
// TextDecoder: the mod sandbox does not guarantee that host API.
function decodeUtf8(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    let cp;
    if (b < 0x80) { cp = b; i += 1; }
    else if (b < 0xe0) { cp = ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f); i += 2; }
    else if (b < 0xf0) { cp = ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f); i += 3; }
    else { cp = ((b & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f); i += 4; }
    out += String.fromCodePoint(cp);
  }
  return out;
}

// Unified diff text -> [{ path, hunks, newContent, oldContent, binary, modeOnly }].
// Each line: { type: " "|"+"|"-", text, oldLine, newLine } (1-based, null on
// the side the line does not exist). Contents are rebuilt from the lines, so
// full-file context (-U1000000) yields the whole file on each side.
export function parseDiff(text) {
  const files = [];
  for (const chunk of text.split(/^diff --git /m)) {
    if (!chunk.trim()) continue;
    const nl = chunk.indexOf("\n");
    const header = nl === -1 ? chunk : chunk.slice(0, nl);
    const body = nl === -1 ? "" : chunk.slice(nl + 1);
    const path = markerPath(body) ?? headerPath(header);
    if (!path) continue;
    const hunks = [];
    let hunk = null;
    let oldLine = 0;
    let newLine = 0;
    for (const line of body.split("\n")) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (m) {
        hunk = { header: line, oldStart: Number(m[1]), newStart: Number(m[3]), lines: [] };
        hunks.push(hunk);
        oldLine = Number(m[1]);
        newLine = Number(m[3]);
        continue;
      }
      if (!hunk) continue;
      if (line.startsWith("+")) {
        hunk.lines.push({ type: "+", text: line.slice(1), oldLine: null, newLine });
        newLine++;
      } else if (line.startsWith("-")) {
        hunk.lines.push({ type: "-", text: line.slice(1), oldLine, newLine: null });
        oldLine++;
      } else if (line.startsWith(" ")) {
        hunk.lines.push({ type: " ", text: line.slice(1), oldLine, newLine });
        oldLine++;
        newLine++;
      }
    }
    const newContent = [];
    const oldContent = [];
    for (const h of hunks) {
      for (const l of h.lines) {
        if (l.type !== "-" && l.newLine) newContent[l.newLine - 1] = l.text;
        if (l.type !== "+" && l.oldLine) oldContent[l.oldLine - 1] = l.text;
      }
    }
    const binary = /^Binary files /m.test(body) || /^GIT binary patch/m.test(body);
    const modeOnly = !hunks.length && /^old mode /m.test(body);
    files.push({ path, hunks, newContent, oldContent, binary, modeOnly });
  }
  return files;
}

// A whole file as an all-added diff: untracked files, and the content of
// tracked files in `all` mode (rendered as context, see main.js).
export function fileAsAdded(path, content) {
  const lines = content === "" ? [] : content.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const hunk = {
    header: `@@ -0,0 +1,${lines.length} @@`,
    oldStart: 0,
    newStart: 1,
    lines: lines.map((text, i) => ({ type: "+", text, oldLine: null, newLine: i + 1 })),
  };
  return { path, hunks: lines.length ? [hunk] : [], newContent: lines, oldContent: [] };
}

// The hunk containing a line: [first, last] line numbers on the side the
// annotation names ("-" reads the old side, everything else the new), or null.
// Used by the "hunk" keyword expansion.
export function hunkRange(file, line, type = "+") {
  const old = type === "-";
  for (const h of file.hunks) {
    const nums = h.lines.map((l) => (old ? l.oldLine : l.newLine)).filter((n) => n);
    if (!nums.length) continue;
    const first = nums[0];
    const last = nums[nums.length - 1];
    if (line >= first && line <= last) return [first, last];
  }
  return null;
}

// Greedy word wrap over coloured runs, returning the wrapped lines as runs.
// One algorithm owns both the row height (wrappedLines) and what the wrap
// view draws, so a row is never sized for a different wrap than it shows.
// Spaces are tokens, not separators: a line's leading indent is kept on the
// first line and internal spacing survives verbatim (code alignment);
// continuation lines start at the column, words pack into `chars`, and an
// overlong word hard-splits from a fresh line.
export function wrapRuns(runs, chars) {
  if (chars <= 0) return [runs];
  const text = runs.map((r) => r.text).join("");
  const kinds = [];
  for (const r of runs) for (let i = 0; i < r.text.length; i++) kinds.push(r.kind);
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const space = text[i] === " ";
    let j = i;
    while (j < text.length && (text[j] === " ") === space) j++;
    tokens.push([i, j, space]);
    i = j;
  }
  const lines = [];
  let line = [];
  let used = 0;
  const emit = (start, end) => {
    let a = start;
    while (a < end) {
      let b = a;
      while (b < end && kinds[b] === kinds[a]) b++;
      const seg = { text: text.slice(a, b), kind: kinds[a] };
      const last = line[line.length - 1];
      if (last && last.kind === seg.kind) last.text += seg.text;
      else line.push(seg);
      a = b;
    }
  };
  const newline = () => { lines.push(line); line = []; used = 0; };
  for (const [start, end, space] of tokens) {
    const w = end - start;
    if (space) {
      if (used === 0) {
        // Indent belongs to the first line only; continuation lines start
        // at the column.
        if (lines.length === 0) { emit(start, end); used += w; }
      } else if (used + w <= chars) {
        emit(start, end);
        used += w;
      } else {
        newline();
      }
      continue;
    }
    if (used && used + w > chars) newline();
    if (w > chars) {
      let off = start;
      while (end - off > chars) { emit(off, off + chars); newline(); off += chars; }
      emit(off, end);
      used = end - off;
    } else {
      emit(start, end);
      used += w;
    }
  }
  lines.push(line);
  return lines;
}

// Greedy word wrap line count, so wrapped rows can be sized in whole row
// heights: the pitch stays identical to unwrapped rows.
export function wrappedLines(text, chars) {
  return wrapRuns([{ text, kind: null }], chars).length;
}
