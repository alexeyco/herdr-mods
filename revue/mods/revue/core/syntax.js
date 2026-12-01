// core/syntax.js: Revue's own line lexer. Code as coloured runs for views
// that draw their own rows: keywords, keys, strings, comments, numbers, and
// markdown headings/inline code. Every file gets highlighting: known language
// families use their keywords and comment styles, anything else falls back to
// a generic lexer (strings, numbers, comments, booleans). State carries what
// a line leaves open (a block comment, a template string) into the next line.

export const WHOLE_FILE_LINES = 5000;

const words = (list) => new Set(list.split(" "));
const JS = words(
  "as async await break case catch class const continue debugger default delete do else export extends " +
  "finally for from function get if import in instanceof let new of return set static super switch this " +
  "throw try typeof var void while with yield",
);
const C_LIKE = words(
  "abstract alignas alignof and asm auto bitand bitor bool break case catch char class compl concept " +
  "const constexpr const_cast continue co_await co_return co_yield decltype default delete do double " +
  "dynamic_cast else enum explicit export extern false final float for friend goto if inline int " +
  "interface long mutable namespace new noexcept not nullptr operator or override private protected " +
  "public register reinterpret_cast requires return short signed sizeof static static_assert " +
  "static_cast struct switch template this thread_local throw true try typedef typeid typename union " +
  "unsigned using virtual void volatile wchar_t while xor",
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
  sh: words("if then else elif fi for while do done case esac function in select until time coproc local export readonly shift source alias unset"),
  c: C_LIKE,
  sql: words("select from where insert update delete create table drop alter join left right inner outer full cross on group by order having limit offset values set into as and or not null primary key foreign references index unique default constraint begin commit rollback transaction grant revoke union all distinct case when then else end exists between like in is asc desc"),
  yaml: words("true false yes no on off null"),
  json: words("true false null"),
  toml: words("true false"),
  ini: words("true false yes no on off"),
  lua: words("and break do else elseif end false for function goto if in local nil not or repeat return then true until while"),
  markup: words("html head body div span script style link meta title table tr td th ul ol li p a img form input button section article header footer nav main"),
};
KEYWORDS.jsx = KEYWORDS.js;
KEYWORDS.tsx = KEYWORDS.ts;
KEYWORDS.mjs = KEYWORDS.js;
KEYWORDS.cjs = KEYWORDS.js;
KEYWORDS.bash = KEYWORDS.sh;
KEYWORDS.zsh = KEYWORDS.sh;
KEYWORDS.fish = KEYWORDS.sh;
KEYWORDS.ps1 = KEYWORDS.sh;
KEYWORDS.cpp = KEYWORDS.c;
KEYWORDS.cc = KEYWORDS.c;
KEYWORDS.cxx = KEYWORDS.c;
KEYWORDS.hpp = KEYWORDS.c;
KEYWORDS.h = KEYWORDS.c;
KEYWORDS.cs = KEYWORDS.c;
KEYWORDS.java = KEYWORDS.c;
KEYWORDS.kt = KEYWORDS.c;
KEYWORDS.kts = KEYWORDS.c;
KEYWORDS.swift = KEYWORDS.c;
KEYWORDS.php = KEYWORDS.c;
KEYWORDS.scala = KEYWORDS.c;
KEYWORDS.groovy = KEYWORDS.c;
KEYWORDS.dart = KEYWORDS.c;
KEYWORDS.css = KEYWORDS.c;
KEYWORDS.scss = KEYWORDS.c;
KEYWORDS.less = KEYWORDS.c;
KEYWORDS.tf = KEYWORDS.yaml;
KEYWORDS.hcl = KEYWORDS.yaml;
KEYWORDS.generic = words("true false null nil none yes no on off");

const EXT = {
  js: "js", jsx: "js", mjs: "js", cjs: "js", ts: "ts", tsx: "ts", go: "go", rs: "rs",
  py: "py", rb: "rb", sh: "sh", bash: "sh", zsh: "sh", fish: "sh", ps1: "sh",
  md: "md", markdown: "md",
  yaml: "yaml", yml: "yaml", json: "json", toml: "toml", ini: "ini", cfg: "ini", conf: "ini",
  c: "c", h: "c", cpp: "c", cc: "c", cxx: "c", hpp: "c", cs: "c", java: "c", kt: "c", kts: "c",
  swift: "c", php: "c", scala: "c", groovy: "c", dart: "c", css: "c", scss: "c", less: "c",
  sql: "sql", lua: "lua", html: "markup", htm: "markup", xml: "markup", svg: "markup",
  tf: "yaml", hcl: "yaml",
};

// Comment styles per language family.
const HASH = new Set(["py", "rb", "sh", "yaml", "toml", "ini", "generic"]);
const SLASH = new Set(["js", "ts", "go", "rs", "c", "sql", "lua", "generic"]);
const BLOCK = new Set(["js", "ts", "go", "rs", "c", "css", "markup", "generic"]);
const DASH = new Set(["sql", "lua"]);
const ANGLE = new Set(["markup"]);
const KEY_LANGS = new Set(["yaml", "json", "toml", "ini"]);

export function languageOf(path) {
  const name = (path ?? "").split("/").pop().toLowerCase();
  if (name === "dockerfile" || name === "makefile" || name === "gnumakefile") return "sh";
  const ext = name.includes(".") ? name.split(".").pop() : "";
  return EXT[ext] ?? "generic";
}

// Run kinds resolve against the theme, so light and dark both read.
export function syntaxColors(t) {
  return { keyword: t.ansi5, key: t.ansi4, string: t.ansi2, comment: t.dim, number: t.ansi3 };
}

const isWord = (c) => /[A-Za-z0-9_$]/.test(c);
const isDigit = (c) => c >= "0" && c <= "9";

// One line as { runs, state }. `state` is { block, tpl } — what stays open.
export function tokenizeLine(line, language, state = null) {
  const lang = language ?? "generic";
  const open = { block: state?.block ?? false, tpl: state?.tpl ?? false };
  const runs = [];
  const push = (text, kind) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) last.text += text;
    else runs.push({ text, kind });
  };
  if (lang === "md") {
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
  let atLineStart = true;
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
      atLineStart = false;
      continue;
    }
    if (open.tpl) {
      let j = i;
      while (j < line.length && line[j] !== "`") j += line[j] === "\\" ? 2 : 1;
      push(line.slice(i, Math.min(j + 1, line.length)), "string");
      open.tpl = j >= line.length;
      i = j + 1;
      atLineStart = false;
      continue;
    }
    if (BLOCK.has(lang) && two === "/*") {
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
      atLineStart = false;
      continue;
    }
    if (ANGLE.has(lang) && line.slice(i, i + 4) === "<!--") {
      flush();
      const end = line.indexOf("-->", i + 4);
      if (end === -1) {
        push(line.slice(i), "comment");
        open.block = true;
        i = line.length;
      } else {
        push(line.slice(i, end + 3), "comment");
        i = end + 3;
      }
      atLineStart = false;
      continue;
    }
    if ((SLASH.has(lang) && two === "//") || (HASH.has(lang) && c === "#") || (DASH.has(lang) && two === "--")) {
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
      atLineStart = false;
      continue;
    }
    if (isDigit(c) && !isWord(line[i - 1] ?? "")) {
      flush();
      let j = i;
      while (j < line.length && /[0-9a-fA-FxX._]/.test(line[j])) j++;
      push(line.slice(i, j), "number");
      i = j;
      atLineStart = false;
      continue;
    }
    if (isWord(c)) {
      let j = i;
      while (j < line.length && isWord(line[j])) j++;
      const word = line.slice(i, j);
      const rest = line.slice(j);
      if (KEY_LANGS.has(lang) && atLineStart && /^\s*[:=]/.test(rest)) {
        flush();
        push(word, "key");
      } else if (KEYWORDS[lang]?.has(word) || KEYWORDS[lang]?.has(word.toLowerCase())) {
        flush();
        push(word, "keyword");
      } else plain += word;
      i = j;
      atLineStart = false;
      continue;
    }
    if (c !== " " && c !== "\t") atLineStart = false;
    plain += c;
    i++;
  }
  flush();
  return { runs: runs.length ? runs : [{ text: "", kind: null }], state: open };
}
