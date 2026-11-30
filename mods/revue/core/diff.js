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

// The b/ side of a `diff --git a/… b/…` header, unquoted when git quoted it.
// The runner sets core.quotePath=false, so UTF-8 names arrive raw; git still
// quotes control characters, with octal byte escapes JSON cannot parse.
function headerPath(header) {
  const m = / b\/(.+)$/.exec(header);
  if (!m) return null;
  const raw = m[1];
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

// Unified diff text -> [{ path, hunks, newContent, oldContent }].
// Each line: { type: " "|"+"|"-", text, oldLine, newLine } (1-based, null on
// the side the line does not exist). Contents are rebuilt from the lines, so
// full-file context (-U1000000) yields the whole file on each side.
export function parseDiff(text) {
  const files = [];
  for (const chunk of text.split(/^diff --git /m)) {
    if (!chunk.trim()) continue;
    const nl = chunk.indexOf("\n");
    const header = nl === -1 ? chunk : chunk.slice(0, nl);
    const path = headerPath(header);
    if (!path) continue;
    const body = nl === -1 ? "" : chunk.slice(nl + 1);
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
    files.push({ path, hunks, newContent, oldContent });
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

// The hunk containing a new-side line: [first, last] new-side line numbers,
// or null. Used by the "hunk" keyword expansion.
export function hunkRange(file, line) {
  for (const h of file.hunks) {
    const nums = h.lines.filter((l) => l.newLine).map((l) => l.newLine);
    if (!nums.length) continue;
    const first = nums[0];
    const last = nums[nums.length - 1];
    if (line >= first && line <= last) return [first, last];
  }
  return null;
}

// Greedy word wrap line count, so wrapped rows can be sized in whole row
// heights: the pitch stays identical to unwrapped rows.
export function wrappedLines(text, chars) {
  if (chars <= 0) return 1;
  let lines = 1;
  let used = 0;
  for (const word of text.split(" ")) {
    const w = word.length;
    if (used && used + 1 + w > chars) {
      lines++;
      used = 0;
    }
    if (w > chars) {
      lines += Math.floor((w - 1) / chars);
      used = w % chars || chars;
    } else used = used ? used + 1 + w : w;
  }
  return lines;
}
