// core/syntax.js: Revue's own line lexer. Code as coloured runs for views
// that draw their own rows: keywords, strings, comments, numbers, and
// markdown headings/inline code. State carries what a line leaves open
// (a block comment, a template string) into the next line.

export const WHOLE_FILE_LINES = 5000;

const words = (list) => new Set(list.split(" "));
const JS = words(
  "as async await break case catch class const continue debugger default delete do else export extends " +
  "finally for from function get if import in instanceof let new of return set static super switch this " +
  "throw try typeof var void while with yield",
);
const KEYWORDS = {
  js: JS,
  ts: words(
    "as async await break case catch class const continue declare default delete do else enum export extends " +
    "finally for from function get if implements import in infer instanceof interface is keyof let namespace " +
    "new of private protected public readonly return satisfies set static super switch this throw try type " +
    "typeof var void while with yield",
  ),
  go: words("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var"),
  rs: words("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self static struct super trait type unsafe use where while"),
  py: words("and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield"),
  rb: words("alias and begin break case class def do else elsif end ensure for if in module next not or redo require rescue retry return self super then undef unless until when while yield"),
  sh: words("if then else elif fi for while do done case esac function in select until time coproc"),
};
KEYWORDS.jsx = KEYWORDS.js;
KEYWORDS.tsx = KEYWORDS.ts;
KEYWORDS.mjs = KEYWORDS.js;
KEYWORDS.cjs = KEYWORDS.js;
KEYWORDS.bash = KEYWORDS.sh;
KEYWORDS.zsh = KEYWORDS.sh;

const EXT = {
  js: "js", jsx: "js", mjs: "js", cjs: "js", ts: "ts", tsx: "ts", go: "go", rs: "rs",
  py: "py", rb: "rb", sh: "sh", bash: "sh", zsh: "sh", md: "md", markdown: "md",
};
const HASH_COMMENT = new Set(["py", "rb", "sh"]);
const BLOCK_COMMENT = new Set(["js", "ts", "go", "rs"]);

export function languageOf(path) {
  const name = (path ?? "").split("/").pop().toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : "";
  return EXT[ext] ?? null;
}

// Run kinds resolve against the theme, so light and dark both read.
export function syntaxColors(t) {
  return { keyword: t.ansi5, string: t.ansi2, comment: t.dim, number: t.ansi3 };
}

const isWord = (c) => /[A-Za-z0-9_$]/.test(c);
const isDigit = (c) => c >= "0" && c <= "9";

// One line as { runs, state }. `state` is { block, tpl } — what stays open.
export function tokenizeLine(line, language, state = null) {
  const open = { block: state?.block ?? false, tpl: state?.tpl ?? false };
  const runs = [];
  const push = (text, kind) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) last.text += text;
    else runs.push({ text, kind });
  };
  if (!language) return { runs: [{ text: line, kind: null }], state: open };
  if (language === "md") {
    if (/^#{1,6}\s/.test(line)) return { runs: [{ text: line, kind: "keyword" }], state: open };
    let at = 0;
    for (const m of line.matchAll(/`[^`]+`/g)) {
      push(line.slice(at, m.index), null);
      push(m[0], "string");
      at = m.index + m[0].length;
    }
    push(line.slice(at), null);
    return { runs: runs.length ? runs : [{ text: "", kind: null }], state: open };
  }
  let i = 0;
  let plain = "";
  const flush = () => {
    push(plain, null);
    plain = "";
  };
  while (i < line.length) {
    const c = line[i];
    const two = line.slice(i, i + 2);
    if (open.block) {
      const end = line.indexOf("*/", i);
      if (end === -1) {
        push(line.slice(i), "comment");
        i = line.length;
      } else {
        push(line.slice(i, end + 2), "comment");
        open.block = false;
        i = end + 2;
      }
      continue;
    }
    if (open.tpl) {
      let j = i;
      while (j < line.length && line[j] !== "`") j += line[j] === "\\" ? 2 : 1;
      push(line.slice(i, Math.min(j + 1, line.length)), "string");
      open.tpl = j >= line.length;
      i = j + 1;
      continue;
    }
    if (BLOCK_COMMENT.has(language) && two === "/*") {
      flush();
      const end = line.indexOf("*/", i + 2);
      if (end === -1) {
        push(line.slice(i), "comment");
        open.block = true;
        i = line.length;
      } else {
        push(line.slice(i, end + 2), "comment");
        i = end + 2;
      }
      continue;
    }
    if (BLOCK_COMMENT.has(language) && two === "//" || HASH_COMMENT.has(language) && c === "#") {
      flush();
      push(line.slice(i), "comment");
      i = line.length;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      flush();
      let j = i + 1;
      while (j < line.length && line[j] !== c) j += line[j] === "\\" ? 2 : 1;
      push(line.slice(i, Math.min(j + 1, line.length)), "string");
      if (c === "`" && j >= line.length) open.tpl = true;
      i = j + 1;
      continue;
    }
    if (isDigit(c) && !isWord(line[i - 1] ?? "")) {
      flush();
      let j = i;
      while (j < line.length && /[0-9a-fA-FxX._]/.test(line[j])) j++;
      push(line.slice(i, j), "number");
      i = j;
      continue;
    }
    if (isWord(c)) {
      let j = i;
      while (j < line.length && isWord(line[j])) j++;
      const word = line.slice(i, j);
      if (KEYWORDS[language]?.has(word)) {
        flush();
        push(word, "keyword");
      } else plain += word;
      i = j;
      continue;
    }
    plain += c;
    i++;
  }
  flush();
  return { runs: runs.length ? runs : [{ text: "", kind: null }], state: open };
}
