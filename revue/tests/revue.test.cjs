// revue.test.cjs: glues the mod's pure-logic files into one scope (imports
// stripped, Herdr stubbed) and tests them with node --test. A new pure file
// goes in FILES, in import order; top-level names must stay unique.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const MOD = path.join(__dirname, "..", "mods", "revue");
const FILES = ["core/settings.js", "core/source.js", "core/diff.js", "core/layout.js", "core/tree.js", "core/annotations.js", "core/keys.js", "core/file-icons.js", "core/syntax.js", "core/session.js"];

const source = FILES.map((f) =>
  fs.readFileSync(path.join(MOD, f), "utf8")
    .replace(/^import .*$/gm, "")
    .replace(/^export /gm, ""),
).join("\n");

const sandbox = {
  console,
  readTextFile: async () => null,
  appHome: () => "/tmp/herdr-app",
};
vm.createContext(sandbox);
// const/class declarations stay in the script's lexical scope; hand the
// names the tests use to the sandbox explicitly.
const NAMES = [
  "DEFAULT_SETTINGS", "ENUMS", "mergeSettings",
  "pickAgent", "chooseSource",
  "parseNameStatus", "parseDiff", "fileAsAdded", "hunkRange",
  "buildTree", "flattenTree",
  "Annotations", "languageFor", "formatAnnotations",
  "BINDINGS", "resolveBinding",
  "ReviewSession",
  "fileIcon", "isLight",
  "tokenizeLine", "languageOf",
  "wrappedLines", "wrapRuns",
  "CHAR_W", "GUTTER_W", "LANE_W", "CELL_GAP", "textStart", "wrapChars", "rowHeightFor", "editWindowRange", "shortPath",
];
vm.runInContext(source + `\n;Object.assign(globalThis, { ${NAMES.join(", ")} });`, sandbox, { filename: "revue-glue.js" });
const {
  DEFAULT_SETTINGS, ENUMS, mergeSettings,
  pickAgent, chooseSource,
  parseDiff, parseNameStatus, fileAsAdded, hunkRange,
  buildTree, flattenTree,
  Annotations, formatAnnotations, languageFor,
  BINDINGS, resolveBinding,
  ReviewSession,
  fileIcon, isLight,
  tokenizeLine, languageOf,
  wrappedLines, wrapRuns,
  CHAR_W, GUTTER_W, LANE_W, CELL_GAP, textStart, wrapChars, rowHeightFor, editWindowRange, shortPath,
} = sandbox;

const SAMPLE = [
  "diff --git a/src/app.js b/src/app.js",
  "index 1111111..2222222 100644",
  "--- a/src/app.js",
  "+++ b/src/app.js",
  "@@ -1,3 +1,4 @@",
  " const a = 1;",
  "-const b = 2;",
  "+const b = 3;",
  "+const c = 4;",
  " const d = 5;",
  "",
].join("\n");

test("parseDiff: lines, numbers and rebuilt contents", () => {
  const [file] = parseDiff(SAMPLE);
  assert.equal(file.path, "src/app.js");
  assert.equal(file.hunks.length, 1);
  const lines = file.hunks[0].lines;
  assert.deepEqual(lines.map((l) => l.type), [" ", "-", "+", "+", " "]);
  assert.deepEqual(lines.map((l) => l.oldLine), [1, 2, null, null, 3]);
  assert.deepEqual(lines.map((l) => l.newLine), [1, null, 2, 3, 4]);
  assert.deepEqual(file.newContent, ["const a = 1;", "const b = 3;", "const c = 4;", "const d = 5;"]);
  assert.deepEqual(file.oldContent, ["const a = 1;", "const b = 2;", "const d = 5;"]);
});

test("parseDiff: several files and empty input", () => {
  const two = SAMPLE + SAMPLE.replaceAll("src/app.js", "lib/other.go");
  assert.deepEqual(parseDiff(two).map((f) => f.path), ["src/app.js", "lib/other.go"]);
  assert.deepEqual(parseDiff(""), []);
});

test("parseDiff: UTF-8 paths raw (quotePath=false) and octal-quoted fallback", () => {
  const raw = SAMPLE.replaceAll("src/app.js", "src/привет.js");
  assert.equal(parseDiff(raw)[0].path, "src/привет.js");
  // Git's octal byte escapes are not JSON: \320\277 = п, \321\200 = р.
  const quoted = SAMPLE.replaceAll("src/app.js", '"src/\\320\\277\\321\\200.js"');
  assert.equal(parseDiff(quoted)[0].path, "src/пр.js");
});

test("parseDiff: a path containing ' b/' is read from the +++ marker", () => {
  const diff = "diff --git a/foo b/bar.js b/foo b/bar.js\n--- a/foo b/bar.js\n+++ b/foo b/bar.js\n@@ -1,1 +1,1 @@\n-x\n+y\n";
  assert.equal(parseDiff(diff)[0].path, "foo b/bar.js");
});

test("parseNameStatus: plain and rename pairs", () => {
  const raw = "M\0a.js\0A\0b.js\0R100\0old.js\0new.js\0D\0gone.js\0";
  const marks = parseNameStatus(raw);
  assert.equal(marks.get("a.js"), "M");
  assert.equal(marks.get("b.js"), "A");
  assert.equal(marks.get("new.js"), "R");
  assert.equal(marks.get("old.js"), undefined);
  assert.equal(marks.get("gone.js"), "D");
});

test("fileAsAdded: whole file as one added hunk", () => {
  const file = fileAsAdded("new.txt", "one\ntwo\n");
  assert.equal(file.hunks.length, 1);
  assert.equal(file.hunks[0].header, "@@ -0,0 +1,2 @@");
  assert.deepEqual(file.newContent, ["one", "two"]);
  assert.deepEqual(file.oldContent, []);
  assert.deepEqual(fileAsAdded("empty.txt", "").hunks, []);
});

test("hunkRange: the hunk containing a line", () => {
  const [file] = parseDiff(SAMPLE);
  assert.deepEqual(hunkRange(file, 2), [1, 4]);
  assert.equal(hunkRange(file, 99), null);
});

test("tree: hierarchy, dirs first, collapse", () => {
  const tree = buildTree(["src/app.js", "src/lib/x.js", "README.md", "src/a.js"]);
  const rows = flattenTree(tree, new Set());
  assert.deepEqual(rows.map((r) => r.node.path), ["src", "src/lib", "src/lib/x.js", "src/a.js", "src/app.js", "README.md"]);
  assert.deepEqual(rows.map((r) => r.depth), [0, 1, 2, 1, 1, 0]);
  const folded = flattenTree(tree, new Set(["src/lib"]));
  assert.deepEqual(folded.map((r) => r.node.path), ["src", "src/lib", "src/a.js", "src/app.js", "README.md"]);
});

test("annotations: replace on the same line, delete, order", () => {
  const a = new Annotations();
  a.set({ file: "b.js", line: 5, endLine: null, type: "+", text: "first" });
  a.set({ file: "b.js", line: 5, endLine: null, type: "+", text: "second" });
  assert.equal(a.size, 1);
  assert.equal(a.get("b.js", 5, "+").text, "second");
  a.set({ file: "a.js", line: 0, endLine: null, type: "file", text: "whole file" });
  a.set({ file: "a.js", line: 2, endLine: null, type: " ", text: "context note" });
  assert.deepEqual(a.list().map((x) => [x.file, x.line]), [["a.js", 0], ["a.js", 2], ["b.js", 5]]);
  assert.equal(a.countFor("a.js"), 2);
  assert.ok(a.delete("b.js", 5, "+"));
  assert.equal(a.size, 2);
});

test("annotations: countFor tracks replace and delete", () => {
  const a = new Annotations();
  a.set({ file: "x.js", line: 1, endLine: null, type: "+", text: "one" });
  a.set({ file: "x.js", line: 1, endLine: null, type: "+", text: "two" });
  assert.equal(a.countFor("x.js"), 1, "a replace does not double the count");
  assert.equal(a.countFor("absent.js"), 0);
  a.delete("x.js", 1, "+");
  assert.equal(a.countFor("x.js"), 0, "the last delete empties the count");
  a.set({ file: "x.js", line: 2, endLine: null, type: "+", text: "three" });
  assert.equal(a.countFor("x.js"), 1, "the count comes back");
});

test("formatAnnotations: body lines that look like fences are protected", () => {
  const a = new Annotations();
  a.set({ file: "a.js", line: 1, endLine: null, type: "+", text: "before\n```\nafter" });
  const contents = new Map([["a.js", { newContent: ["code"], oldContent: [] }]]);
  const out = formatAnnotations(a, contents);
  assert.ok(out.includes("\n ```\n"), "a fence-looking body line gets a leading space");
});

test("formatAnnotations: indented header- and fence-looking body lines are protected", () => {
  const a = new Annotations();
  a.set({ file: "a.js", line: 1, endLine: null, type: "+", text: "  ## heading\n   ```" });
  const contents = new Map([["a.js", { newContent: ["code"], oldContent: [] }]]);
  const out = formatAnnotations(a, contents);
  assert.ok(out.includes("\n   ## heading"), "an indented header-looking line gets a leading space");
  assert.ok(out.includes("\n    ```"), "an indented fence-looking line gets a leading space");
});

test("formatAnnotations: the context fence outruns a fence-like quoted line", () => {
  const a = new Annotations();
  a.set({ file: "a.md", line: 1, endLine: null, type: " ", text: "fix the fence" });
  const contents = new Map([["a.md", { newContent: ["```", "code", "```"], oldContent: [] }]]);
  const out = formatAnnotations(a, contents);
  assert.ok(out.includes("````md\n```\n````"), "the quoted fence stays verbatim inside a longer block");
});

test("formatAnnotations: entry headers, fenced context, ordering", () => {
  const a = new Annotations();
  a.set({ file: "src/app.js", line: 2, endLine: null, type: "+", text: "Rename this" });
  const contents = new Map([["src/app.js", {
    newContent: ["const a = 1;", "const b = 3;", "const c = 4;", "const d = 5;"],
    oldContent: ["const a = 1;", "const b = 2;", "const d = 5;"],
  }]]);
  const expected = [
    "## src/app.js:2 (+)",
    "```js",
    "const b = 3;",
    "```",
    "Rename this",
  ].join("\n");
  assert.equal(formatAnnotations(a, contents), expected);
});

test("formatAnnotations: exact lines, deleted side, file-level, unknown extension", () => {
  const content = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
  const a = new Annotations();
  a.set({ file: "big.py", line: 10, endLine: null, type: " ", text: "why?" });
  a.set({ file: "big.py", line: 2, endLine: null, type: "-", text: "gone" });
  a.set({ file: "data.xyz", line: 1, endLine: null, type: "+", text: "unknown ext" });
  a.set({ file: "README.md", line: 0, endLine: null, type: "file", text: "file note" });
  const contents = new Map([
    ["big.py", { newContent: content, oldContent: content }],
    ["data.xyz", { newContent: ["only line"], oldContent: [] }],
    ["README.md", { newContent: [], oldContent: [] }],
  ]);
  const out = formatAnnotations(a, contents);
  assert.ok(out.includes("```py\nline 10\n```"), "exactly the commented line");
  assert.ok(out.includes("## big.py:10\n```py"), "a context line's header carries no empty parentheses");
  assert.ok(out.includes("## big.py:2 (-)\n```py\nline 2\n```"), "deleted side, exactly one line");
  assert.ok(out.includes("```\nonly line\n```"));
  assert.ok(out.includes("## README.md (file-level)\nfile note"));
  assert.ok(!out.includes("## README.md (file-level)\n```"));
  assert.ok(out.indexOf("## big.py") < out.indexOf("## data.xyz"));
  assert.ok(out.indexOf("## big.py:2") < out.indexOf("## big.py:10"));
});

test("formatAnnotations: hunk range header and body header protection", () => {
  const a = new Annotations();
  a.set({ file: "a.js", line: 3, endLine: 8, type: "+", text: "fix this hunk\n## not a header" });
  const contents = new Map([["a.js", { newContent: Array.from({ length: 12 }, (_, i) => `l${i + 1}`), oldContent: [] }]]);
  const out = formatAnnotations(a, contents);
  assert.ok(out.startsWith("## a.js:3-8 (+)\n```js\n"));
  assert.ok(out.includes("\n ## not a header"));
});

test("languageFor: known extensions and special names", () => {
  assert.equal(languageFor("src/app.js"), "js");
  assert.equal(languageFor("x/y.PY"), "py");
  assert.equal(languageFor("Dockerfile"), "dockerfile");
  assert.equal(languageFor("data.xyz"), "");
  assert.equal(languageFor("LICENSE"), "");
});

test("settings: defaults, enums, unknown keys", () => {
  assert.deepEqual(mergeSettings(DEFAULT_SETTINGS, {}), { filter: "unstaged" });
  assert.deepEqual(mergeSettings(DEFAULT_SETTINGS, { filter: "all" }), { filter: "all" });
  const problems = [];
  const merged = mergeSettings(DEFAULT_SETTINGS, { filter: "bogus", nope: 1 }, problems);
  assert.equal(merged.filter, "unstaged");
  assert.equal(problems.length, 2);
});

test("source: pickAgent — one wins, several prefer the remembered tab", () => {
  const a1 = { tab: "t1" };
  const a2 = { tab: "t2" };
  assert.strictEqual(pickAgent([a1], undefined), a1);
  assert.strictEqual(pickAgent([a1, a2], "t2"), a2);
  assert.equal(pickAgent([a1, a2], "t9"), null);
  assert.equal(pickAgent([a1, a2], undefined), null);
  assert.equal(pickAgent([], "t1"), null);
});

test("source: chooseSource — resolved, live draft, live remembered, else null", () => {
  const resolved = { tab: "r" };
  const draftSource = { tab: "d" };
  const remembered = { tab: "m" };
  const alive = (s) => s.tab !== "dead";
  assert.strictEqual(chooseSource({ resolved, draft: { source: draftSource }, remembered }, alive), resolved);
  assert.strictEqual(chooseSource({ resolved: null, draft: { source: draftSource }, remembered }, alive), draftSource);
  assert.strictEqual(chooseSource({ resolved: null, draft: { source: { tab: "dead" } }, remembered }, alive), remembered);
  assert.equal(chooseSource({ resolved: null, draft: null, remembered: { tab: "dead" } }, alive), null);
  assert.equal(chooseSource({ resolved: null, draft: null, remembered: null }, alive), null);
});

test("session: open restores a draft from the same tab only", async () => {
  const note = { file: "b.js", line: 1, endLine: null, type: "+", text: "mine" };
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged", { source: { tab: "other" }, state: { annotations: [note], reviewed: [] } });
  assert.equal(s.annotations.size, 0, "another tab's draft is not restored");
  const t = new ReviewSession(stubGateway());
  await t.open(SOURCE, "unstaged", { source: { tab: SOURCE.tab }, state: { annotations: [note], reviewed: ["src/app.js"] } });
  assert.equal(t.annotations.size, 1);
  assert.ok(t.reviewed.has("src/app.js"));
});

test("schema, mod.json and defaults agree", () => {
  const schema = JSON.parse(fs.readFileSync(path.join(MOD, "mod.schema.json"), "utf8"));
  const mod = JSON.parse(fs.readFileSync(path.join(MOD, "mod.json"), "utf8"));
  const props = schema.properties.settings.properties;
  assert.deepEqual(Object.keys(props).sort(), Object.keys(DEFAULT_SETTINGS).sort());
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    assert.equal(props[key].default, value, `${key} default`);
    assert.deepEqual(props[key].enum, ENUMS[key], `${key} enum`);
  }
  assert.equal(mod.$schema, "./mod.schema.json");
  assert.equal(mod.place, "none");
  assert.match(mod.version, /^\d+\.\d+\.\d+$/);
});

test("keys: the spec's actions are bound, the exclusions are not", () => {
  const actions = new Set(BINDINGS.map((b) => b.action));
  const expected = [
    "down", "up", "page_down", "page_up", "home", "end",
    "scroll_left", "scroll_right",
    "next_hunk", "prev_hunk", "toggle_pane",
    "annotate_line", "annotate_file", "annotation_list", "next_annotation", "prev_annotation", "delete_annotation",
    "toggle_collapsed", "toggle_compact", "toggle_wrap", "toggle_tree", "toggle_line_numbers", "toggle_hunk",
    "mark_reviewed", "filter_annotated", "toggle_untracked", "info", "reload",
    "filter_unstaged", "filter_staged", "filter_all", "filter_reviewed",
  ];
  for (const a of expected) assert.ok(actions.has(a), `missing ${a}`);
  for (const gone of ["quit", "discard_quit", "theme_select", "search", "open_file_in_editor", "open_editor", "toggle_blame", "toggle_word_diff", "flush_output", "half_page_down", "half_page_up", "diff_down", "diff_up", "focus_tree", "focus_diff", "next_item", "prev_item"]) {
    assert.ok(!actions.has(gone), `excluded ${gone} is bound`);
  }
});

test("resolveBinding: keystrokes, shifted punctuation, modifiers", () => {
  assert.equal(resolveBinding({ keystroke: "down" }), "down");
  assert.equal(resolveBinding({ keystroke: "j" }), null, "vim letters are not bound");
  assert.equal(resolveBinding({ keystroke: "shift-j" }), null);
  assert.equal(resolveBinding({ keystroke: "shift-2", key_char: "@", modifiers: {} }), "annotation_list");
  assert.equal(resolveBinding({ keystroke: "shift-]", key_char: "}", modifiers: {} }), "next_annotation");
  assert.equal(resolveBinding({ keystroke: "shift-2", key_char: "@", modifiers: { cmd: true } }), null);
  assert.equal(resolveBinding({ keystroke: "x" }), null);
  assert.equal(resolveBinding({ keystroke: "ctrl-p" }), "toggle_pane");
  assert.equal(resolveBinding({ keystroke: "tab" }), null, "Tab belongs to the window's focus traversal");
});

// ----- the session, with a stub gateway -----

const SAMPLE_B = SAMPLE.replaceAll("src/app.js", "b.js");

function stubGateway(overrides = {}) {
  return {
    snapshot: async () => ({
      branch: "main",
      paths: [],
      nameStatus: "M\0src/app.js\0A\0b.js\0",
      diff: SAMPLE + SAMPLE_B,
      untracked: [],
    }),
    content: async () => "one\ntwo\n",
    ...overrides,
  };
}

const SOURCE = { tab: "t1", space: "s1", agent: "a1", machine: null, root: "/repo" };

test("session: open ingests the snapshot, tree and first selection", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  assert.equal(s.branch, "main");
  assert.deepEqual(s.order, ["b.js", "src/app.js"]);
  assert.equal(s.selected, "b.js");
  assert.deepEqual(s.rows.map((r) => r.node.path), ["src", "src/app.js", "b.js"]);
  assert.ok(s.diffRows.length > 0);
  assert.equal(s.loading, false);
  assert.equal(s.untracked, true, "untracked shown by default");
});

test("session: moving in the tree selects the file at once", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  s.pane = "tree";
  await s.move(-1); // onto the src folder: shown file unchanged
  assert.equal(s.selected, "b.js");
  await s.move(1); // onto src/app.js: shown at once, no Enter
  assert.equal(s.selected, "src/app.js");
  await s.move(1); // onto b.js
  assert.equal(s.selected, "b.js");
  assert.equal(s.rows[s.treeCursor].node.path, "b.js");
});

test("session: annotate, replace, hunk expansion, delete", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.pane = "diff";
  s.diffCursor = s.lineRows().find(({ r }) => r.type === "+").i;
  const line = s.annotationLine(s.cursorLine());
  s.annotate({ file: "src/app.js", line, type: "+" }, "first");
  s.annotate({ file: "src/app.js", line, type: "+" }, "second");
  assert.equal(s.annotations.size, 1);
  assert.equal(s.annotations.get("src/app.js", line, "+").text, "second");
  s.annotate({ file: "src/app.js", line, type: "+" }, "fix this hunk");
  assert.ok(s.annotations.get("src/app.js", line, "+").endLine > line);
  s.deleteAtCursor();
  assert.equal(s.annotations.size, 0);
});

test("session: message carries context and order", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "rename");
  s.annotate({ file: "b.js", line: 0, type: "file" }, "whole file");
  const out = s.message();
  assert.ok(out.indexOf("## b.js (file-level)") < out.indexOf("## src/app.js:2 (+)"));
  assert.ok(out.includes("```js\nconst b = 3;\n```"));
});

test("session: annotated-only filter and reviewed marks", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "b.js", line: 1, type: "+" }, "note");
  s.annotatedOnly = true;
  s.rebuildTree();
  assert.deepEqual(s.order, ["b.js"]);
  s.annotatedOnly = false;
  s.rebuildTree();
  s.markReviewed();
  assert.ok(s.reviewed.has("b.js"));
  s.markReviewed();
  assert.equal(s.reviewed.size, 0);
});

test("session: all mode reads content lazily on select", async () => {
  let reads = 0;
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: ["a.txt", "dir/b.txt"], nameStatus: "", diff: "", untracked: [] }),
    content: async () => { reads++; return "one\ntwo\n"; },
  }));
  await s.open(SOURCE, "all");
  assert.equal(reads, 1); // first file only
  assert.equal(s.files.get("dir/b.txt").lazy, true);
  await s.select("dir/b.txt");
  assert.equal(reads, 2);
  assert.deepEqual(s.files.get("dir/b.txt").newContent, ["one", "two"]);
  assert.equal(s.diffRows.length, 2);
});

test("session: hunk and annotation navigation", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.pane = "diff";
  // One hunk: stepping past it stays put.
  assert.equal(s.stepHunk(1), null);
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "one");
  s.annotate({ file: "b.js", line: 1, type: "+" }, "two");
  const lineRow = s.lineRows().find(({ r }) => r.newLine === 2);
  s.diffCursor = lineRow.i;
  const at = await s.stepAnnotation(-1);
  assert.equal(s.selected, "b.js");
  assert.equal(s.diffCursor, at);
});



test("file-icons: rule precedence, open folders, fallbacks", () => {
  const table = {
    file: "file", folder: "folder",
    fileNames: { makefile: "makefile" },
    folderNames: { ".github/workflows": "workflow" },
    fileExtensions: { js: "javascript", "test.js": "test" },
    open: { folder: "folder-open" },
  };
  assert.equal(fileIcon(null, "a.js"), null);
  assert.equal(fileIcon(table, "src/app.js"), "mods/better-icons/icons/javascript.svg");
  assert.equal(fileIcon(table, "src/app.test.js"), "mods/better-icons/icons/test.svg");
  assert.equal(fileIcon(table, "Makefile"), "mods/better-icons/icons/makefile.svg");
  assert.equal(fileIcon(table, "src", { dir: true, open: true }), "mods/better-icons/icons/folder-open.svg");
  assert.equal(fileIcon(table, "x.unknownext"), "mods/better-icons/icons/file.svg");
  assert.equal(isLight("#ffffff"), true);
  assert.equal(isLight("#101014"), false);
});

test("session: inline comments, quiet folds, syntax runs", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  assert.ok(!s.diffRows.some((r) => r.kind === "hunk"), "no @@ header rows");
  assert.ok(s.diffRows.filter((r) => r.kind === "line").every((r) => r.runs), "syntax runs per row");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "rename this");
  s.buildDiffRows();
  const at = s.diffRows.findIndex((r) => r.kind === "line" && r.newLine === 2);
  assert.equal(s.diffRows[at + 1].kind, "comment");
  assert.equal(s.diffRows[at + 1].text, "rename this");
  s.diffCursor = at;
  s.toggleView("hunk");
  assert.ok(s.diffRows.some((r) => r.kind === "folded"));
  assert.ok(s.diffRows.some((r) => r.kind === "comment"), "comments survive the fold");
  s.toggleView("hunk");
  assert.ok(!s.diffRows.some((r) => r.kind === "folded"));
});

test("session: a folded deletion-only hunk keeps its '-' comment visible", async () => {
  const diff = [
    "diff --git a/gone.js b/gone.js",
    "@@ -1,2 +0,0 @@",
    "-first",
    "-second",
    "",
  ].join("\n");
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: [], nameStatus: "D\0gone.js\0", diff, untracked: [] }),
  }));
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "gone.js", line: 1, type: "-" }, "why removed");
  s.diffCursor = 0;
  s.toggleView("hunk");
  assert.ok(s.diffRows.some((r) => r.kind === "folded"));
  assert.ok(s.diffRows.some((r) => r.kind === "comment" && r.text === "why removed"), "a hunk with no new numbers still shows its '-' note");
});

test("session: a folded mixed hunk keeps its '-' comment by the old numbers", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.annotate({ file: "src/app.js", line: 2, type: "-" }, "old side note");
  s.diffCursor = 0;
  s.toggleView("hunk");
  assert.ok(s.diffRows.some((r) => r.kind === "comment" && r.text === "old side note"), "the '-' note reads under the fold");
});

test("session: hiding reviewed files filters the tree", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  s.reviewed.add("b.js");
  s.hideReviewed = true;
  s.rebuildTree();
  assert.deepEqual(s.order, ["src/app.js"]);
  s.hideReviewed = false;
  s.rebuildTree();
  assert.deepEqual(s.order, ["b.js", "src/app.js"]);
});

test("session: marking reviewed while hidden removes the file at once", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  s.hideReviewed = true;
  s.rebuildTree();
  assert.deepEqual(s.order, ["b.js", "src/app.js"]);
  s.pane = "tree";
  s.treeCursor = 0; // b.js
  s.markReviewed();
  assert.deepEqual(s.order, ["src/app.js"], "marked file leaves the tree immediately");
  s.pane = "diff"; // the shown file is still b.js: Space unmarks it
  s.markReviewed();
  assert.ok(!s.reviewed.has("b.js"));
  assert.deepEqual(s.order, ["b.js", "src/app.js"], "unmarked file comes back");
});

test("syntax: own lexer kinds, carried block and template state", () => {
  assert.equal(languageOf("a/b.js"), "js");
  assert.equal(languageOf("x.unknown"), "generic");
  assert.deepEqual(tokenizeLine("const x = 1;", "js").runs.map((r) => r.kind), ["keyword", null, "number", null]);
  assert.deepEqual(tokenizeLine('let s = "hi";', "js").runs.map((r) => r.kind), ["keyword", null, "string", null]);
  assert.deepEqual(tokenizeLine("// note", "js").runs.map((r) => r.kind), ["comment"]);
  const b1 = tokenizeLine("/* open", "js");
  assert.equal(b1.state.block, true);
  const b2 = tokenizeLine("still */ const x", "js", b1.state);
  assert.equal(b2.state.block, false);
  assert.equal(b2.runs[0].kind, "comment");
  assert.ok(b2.runs.some((r) => r.kind === "keyword"));
  const t1 = tokenizeLine("const t = `open", "js");
  assert.equal(t1.state.tpl, true);
  const t2 = tokenizeLine("close`;", "js", t1.state);
  assert.equal(t2.state.tpl, false);
  assert.equal(t2.runs[0].kind, "string");
  assert.deepEqual(tokenizeLine("# Title", "md").runs.map((r) => r.kind), ["keyword"]);
  assert.deepEqual(tokenizeLine("plain text", null).runs.map((r) => r.kind), [null]);
});

test("layout: the wrap column subtracts exactly the rendered lanes", () => {
  const cs = 14;
  assert.equal(textStart(cs, true), cs * (GUTTER_W * 2 + LANE_W) + CELL_GAP * 3, "two gutters, the comment lane, three gaps between four columns");
  assert.equal(textStart(cs, false), cs * LANE_W + CELL_GAP, "with the gutters hidden only the comment lane stands left of the text");
  assert.equal(wrapChars(900, cs, true), Math.floor((900 - textStart(cs, true)) / (cs * CHAR_W)), "what wrapChars removes is what codeCell draws");
  assert.ok(wrapChars(900, cs, false) > wrapChars(900, cs, true), "hiding the gutters widens the column");
  assert.equal(wrapChars(100, cs, true), 20, "the column never collapses below 20 chars");
});

test("layout: row heights keep one pitch unwrapped and whole pitches wrapped", () => {
  assert.equal(rowHeightFor(false, "line", "x".repeat(200), 40, 21), 21);
  assert.equal(rowHeightFor(true, "comment", "text", 40, 21), 21);
  assert.equal(rowHeightFor(true, "line", "aaa bbb ccc", 6, 21), 3 * 21);
});

test("wrappedLines: greedy word wrap counts whole lines", () => {
  const { wrappedLines } = sandbox;
  assert.equal(wrappedLines("short", 40), 1);
  assert.equal(wrappedLines("aaa bbb ccc", 6), 3);
  assert.equal(wrappedLines("aaa bbb ccc", 7), 2);
  assert.equal(wrappedLines("aaa bbb ccc", 8), 2);
  assert.equal(wrappedLines("x".repeat(25), 10), 3);
  assert.equal(wrappedLines("", 40), 1);
});

test("layout: the edit window covers the viewport and the editor slot", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ kind: "line", type: " ", text: `l${i + 1}`, oldLine: i + 1, newLine: i + 1 }));
  const target = { file: "a.js", line: 5, type: " " };
  const r = editWindowRange(rows, target, "a.js", 0, 60, 20, 20);
  assert.equal(r.at, 4, "the target row is found by its line and side");
  assert.equal(r.from, 0, "the window starts at the visible top");
  assert.ok(r.to > r.at, "the editor slot fits after the target");
  const far = editWindowRange(rows, { file: "a.js", line: 10, type: " " }, "a.js", 0, 20, 20, 20);
  assert.ok(far.to >= 10, "a target below the window stretches it");
  const other = editWindowRange(rows, { file: "b.js", line: 5, type: " " }, "a.js", 0, 60, 20, 20);
  assert.equal(other.at, -1, "another file's target is not in this window");
  const scrolled = editWindowRange(rows, target, "a.js", 40, 60, 20, 20);
  assert.equal(scrolled.from, 2, "the window starts at the row currently on top");
});

test("layout: home paths read as ~", () => {
  assert.equal(shortPath("/Users/alexeyco/etc/github.com/alexeyco/revue"), "~/etc/github.com/alexeyco/revue");
  assert.equal(shortPath("/home/alice/repo"), "~/repo");
  assert.equal(shortPath("/srv/repo"), "/srv/repo");
  assert.equal(shortPath(""), "");
});

test("wrapRuns: the drawn lines are exactly the counted lines", () => {
  const runs = [
    { text: "const ", kind: "keyword" },
    { text: "x = ", kind: null },
    { text: "\"a b c\"", kind: "string" },
  ];
  const text = runs.map((r) => r.text).join("");
  for (const chars of [6, 7, 8, 10, 40]) {
    assert.equal(wrapRuns(runs, chars).length, wrappedLines(text, chars), `chars=${chars}`);
  }
  const wide = wrapRuns(runs, 40);
  assert.equal(wide.length, 1);
  assert.equal(wide[0].map((s) => s.text).join(""), text, "no wrap: runs and spacing unchanged");
  assert.equal(wide[0][0].kind, "keyword", "kinds survive");
  const ind = wrapRuns([{ text: "    const x = 1;", kind: null }], 10);
  assert.ok(ind.length > 1);
  assert.ok(ind[0][0].text.startsWith("    "), "first line keeps its indent");
  assert.ok(!ind[1][0].text.startsWith(" "), "continuation lines start at the column");
  const spaced = wrapRuns([{ text: "a  b", kind: null }], 40);
  assert.equal(spaced[0][0].text, "a  b", "internal spacing survives verbatim");
  const hard = wrapRuns([{ text: "x".repeat(25), kind: null }], 10);
  assert.equal(hard.map((l) => l[0].text).join(""), "x".repeat(25), "a hard-split word loses nothing");
});

test("session: Space in the diff marks reviewed and advances", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  s.pane = "diff";
  assert.equal(s.selected, "b.js");
  s.markReviewed();
  assert.ok(s.reviewed.has("b.js"));
  await s.stepFile(1);
  assert.equal(s.selected, "src/app.js");
  await s.stepFile(1);
  assert.equal(s.selected, "src/app.js", "no next file: stay");
});

test("syntax: yaml keys, comments and scalars highlight", () => {
  const runs = tokenizeLine("name: revue  # the mod", "yaml").runs;
  assert.equal(runs[0].kind, "key");
  assert.equal(runs[0].text, "name");
  assert.ok(runs.some((r) => r.kind === "comment"));
  const bools = tokenizeLine("enabled: true", "yaml").runs;
  assert.ok(bools.some((r) => r.kind === "keyword" && r.text === "true"));
  const num = tokenizeLine("count: 42", "yaml").runs;
  assert.ok(num.some((r) => r.kind === "number"));
});

// ----- session operations, errors and identity -----

test("session: annotate and delete rebuild the rows themselves", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.pane = "diff";
  s.diffCursor = s.lineRows().find(({ r }) => r.type === "+").i;
  const line = s.annotationLine(s.cursorLine());
  s.annotate({ file: "src/app.js", line, type: "+" }, "note");
  assert.ok(s.diffRows.some((r) => r.kind === "comment"), "no manual buildDiffRows needed");
  s.deleteAtCursor();
  assert.ok(!s.diffRows.some((r) => r.kind === "comment"));
});

test("session: row keys survive a comment insertion; clicks address them", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  const lineRow = s.diffRows.find((r) => r.kind === "line" && r.newLine === 3);
  const key = s.rowKey(lineRow);
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "shifts the rows");
  const at = s.diffRows.findIndex((r) => s.rowKey(r) === key);
  assert.equal(s.diffRows[at].newLine, 3, "the same line keeps its key");
  s.clickDiff(key);
  assert.equal(s.diffCursor, at);
  assert.equal(s.pane, "diff");
  s.clickDiff("l:+::999");
  assert.equal(s.diffCursor, at, "a key that no longer names a row is ignored");
});

test("session: the tree cursor rests on the shown file", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  assert.equal(s.rows[s.treeCursor].node.path, "src/app.js");
});

test("session: Space in the diff with the unreviewed filter advances to the next visible file", async () => {
  const SAMPLE_C = SAMPLE.replaceAll("src/app.js", "c.js");
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({
      branch: "main", paths: [], nameStatus: "M\0src/app.js\0A\0b.js\0A\0c.js\0",
      diff: SAMPLE + SAMPLE_B + SAMPLE_C, untracked: [],
    }),
  }));
  await s.open(SOURCE, "unstaged");
  s.hideReviewed = true;
  s.rebuildTree();
  s.pane = "diff";
  await s.select("c.js");
  s.markReviewed();
  assert.deepEqual(s.order, ["b.js", "src/app.js"], "the reviewed file leaves the tree");
  await s.stepFile(1);
  assert.equal(s.selected, "src/app.js", "next visible file, not order[0]");
  assert.equal(s.rows[s.treeCursor].node.path, "src/app.js", "the highlight follows");
});

test("session: selecting another file starts at the top even when row keys collide", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.diffCursor = 2;
  await s.select("b.js");
  assert.equal(s.diffCursor, 0);
});

test("session: a filter rebuild rests the tree cursor on the shown file", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.annotate({ file: "b.js", line: 1, type: "+" }, "note");
  s.toggleAnnotatedOnly();
  assert.deepEqual(s.order, ["b.js"], "the filter hides the shown file");
  s.toggleAnnotatedOnly();
  const at = s.rows.findIndex((r) => r.node.path === "src/app.js");
  assert.ok(at >= 0);
  assert.equal(s.treeCursor, at, "turning the filter off brings the highlight back to the shown file");
});

test("session: clickTree folds folders and names files", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  assert.equal(s.clickTree("src"), null);
  assert.ok(s.collapsed.has("src"));
  assert.equal(s.pane, "tree");
  assert.equal(s.clickTree("b.js"), "b.js");
  assert.equal(s.rows[s.treeCursor].node.path, "b.js");
  assert.equal(s.clickTree("gone.js"), null);
});

test("session: filter and untracked operations report whether a reload is due", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  assert.equal(s.setFilter("unstaged"), false);
  assert.equal(s.setFilter("staged"), true);
  assert.equal(s.toggleUntracked(), false, "untracked belongs to unstaged only");
  s.setFilter("unstaged");
  assert.equal(s.toggleUntracked(), true);
  assert.equal(s.untracked, false);
  s.toggleAnnotatedOnly();
  assert.ok(s.annotatedOnly);
  s.toggleHideReviewed();
  assert.ok(s.hideReviewed);
  assert.equal(s.togglePane(), "diff");
  assert.equal(s.togglePane(), "tree");
});

test("session: serialize and restore carry the unsent review", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  s.annotate({ file: "b.js", line: 0, type: "file" }, "whole file");
  s.reviewed.add("src/app.js");
  const saved = JSON.parse(JSON.stringify(s.serialize()));
  const t = new ReviewSession(stubGateway());
  t.restore(saved);
  await t.open(SOURCE, "unstaged");
  assert.equal(t.annotations.size, 2);
  assert.ok(t.reviewed.has("src/app.js"));
});

test("session: horizontal scroll clamps to the longest line", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  const longest = Math.max(...s.diffRows.filter((r) => r.kind === "line").map((r) => r.text.length));
  s.scrollHorizontal(10000);
  assert.equal(s.diffX, longest);
  s.scrollHorizontal(-10000);
  assert.equal(s.diffX, 0);
});

test("session: either scroll direction answers the diff", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.pane = "tree";
  s.scrollHorizontal(-8);
  assert.equal(s.pane, "diff", "scrolling left is looking at the code too");
});

test("session: a superseded reload cannot overwrite the newer snapshot", async () => {
  let n = 0;
  let releaseLate;
  const s = new ReviewSession(stubGateway({
    snapshot: () => {
      n++;
      const snap = { branch: `b${n}`, paths: [], nameStatus: "", diff: n === 1 ? SAMPLE : SAMPLE.replaceAll("src/app.js", "z.js"), untracked: [] };
      if (n === 1) return new Promise((r) => { releaseLate = () => r(snap); });
      return Promise.resolve(snap);
    },
  }));
  s.source = SOURCE;
  const late = s.reload();
  const quick = s.reload();
  await quick;
  assert.equal(s.branch, "b2");
  releaseLate();
  await late;
  assert.equal(s.branch, "b2", "the late first read lands on the floor, not on the screen");
});

test("session: a stale content failure cannot mark a file unreadable in a newer snapshot", async () => {
  let n = 0;
  let entered;
  const enteredP = new Promise((r) => { entered = r; });
  let failLate;
  let snapA;
  let snapB;
  const snap = { branch: "main", paths: ["a.txt"], nameStatus: "", diff: "", untracked: [] };
  const s = new ReviewSession(stubGateway({
    snapshot: () => {
      n++;
      return n === 1 ? new Promise((r) => { snapA = r; }) : new Promise((r) => { snapB = r; });
    },
    content: () => {
      if (n === 1) {
        entered();
        return new Promise((_r, rej) => { failLate = () => rej(new Error("too large")); });
      }
      return Promise.resolve("one\n");
    },
  }));
  s.source = SOURCE;
  s.filter = "all"; // lazy files: reload reads the selected file's content
  const late = s.reload();
  snapA(snap);
  await enteredP; // reload A waits inside ensureContent
  const quick = s.reload();
  snapB(snap);
  await quick; // reload B installed its own unreadable set and read the file
  failLate();
  await late;
  s.buildDiffRows();
  assert.ok(!s.unreadable.has("a.txt"), "the stale failure lands on the floor, not in the new set");
  assert.deepEqual(s.diffRows.map((r) => r.kind), ["line"]);
});

test("session: syntax runs are cached across rebuilds", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  const before = s.diffRows.find((r) => r.kind === "line" && r.newLine === 1).runs;
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  const after = s.diffRows.find((r) => r.kind === "line" && r.newLine === 1).runs;
  assert.strictEqual(after, before, "the same line reuses its runs");
});

// ----- the session's delivery rules, with a stub draft store -----

function deliveryGateway(overrides = {}) {
  const store = { draft: null };
  const sent = [];
  const g = stubGateway({
    loadDraft: () => store.draft,
    saveDraft: (d) => { store.draft = d; },
    clearDraft: () => { store.draft = null; },
    agentAlive: () => true,
    send: async (source, message) => { sent.push({ source, message }); },
    ...overrides,
  });
  return { g, store, sent };
}

test("session: syncDraft mirrors the review and writes only on change", async () => {
  const { g, store } = deliveryGateway();
  const s = new ReviewSession(g);
  await s.open(SOURCE, "unstaged");
  s.syncDraft();
  assert.equal(store.draft.source.tab, SOURCE.tab);
  assert.deepEqual(store.draft.state.annotations, [], "the binding is stored even before any note");
  let writes = 0;
  g.saveDraft = (d) => { writes++; store.draft = d; };
  s.syncDraft();
  assert.equal(writes, 0, "an unchanged picture is not rewritten");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  s.syncDraft();
  assert.equal(writes, 1);
  assert.equal(store.draft.state.annotations.length, 1);
});

test("session: deliver clears before the send settles", async () => {
  const { g, store, sent } = deliveryGateway();
  let release;
  g.send = (source, message) => {
    sent.push({ source, message });
    return new Promise((r) => { release = r; });
  };
  const s = new ReviewSession(g);
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  s.syncDraft();
  const closing = s.deliver();
  assert.equal(store.draft, null, "cleared while the send is in flight");
  release();
  await closing;
  assert.equal(sent.length, 1);
  assert.ok(sent[0].message.includes("## src/app.js:2 (+)"));
  assert.equal(store.draft, null, "delivered notes do not resurrect");
});

test("session: a failed send puts the notes back", async () => {
  const { g, store } = deliveryGateway({ send: async () => { throw new Error("agent gone"); } });
  const s = new ReviewSession(g);
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  s.syncDraft();
  await s.deliver();
  assert.equal(store.draft.state.annotations[0].text, "note", "the notes survive for the next open");
});

test("session: a dead agent keeps the draft without a send", async () => {
  const { g, store, sent } = deliveryGateway({ agentAlive: () => false });
  const s = new ReviewSession(g);
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  s.syncDraft();
  await s.deliver();
  assert.equal(sent.length, 0);
  assert.ok(store.draft, "the notes survive for the next open");
});

test("session: a pass with nothing to send clears the draft", async () => {
  const { g, store, sent } = deliveryGateway();
  const s = new ReviewSession(g);
  await s.open(SOURCE, "unstaged");
  s.reviewed.add("b.js");
  s.syncDraft();
  assert.ok(store.draft);
  await s.deliver();
  assert.equal(sent.length, 0);
  assert.equal(store.draft, null, "marks end with the pass");
});

test("session: submitting an empty comment removes it", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  await s.select("src/app.js");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  assert.equal(s.annotations.size, 1);
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "");
  assert.equal(s.annotations.size, 0);
  assert.ok(!s.diffRows.some((r) => r.kind === "comment"), "the inline row goes with it");
});

test("session: select and jump report the position to reveal", async () => {
  const s = new ReviewSession(stubGateway());
  await s.open(SOURCE, "unstaged");
  assert.deepEqual(await s.select("src/app.js"), { pane: "diff", index: 0 }, "a plain select starts at the top");
  s.annotate({ file: "src/app.js", line: 2, type: "+" }, "note");
  await s.select("b.js");
  const jump = await s.jumpToAnnotation({ file: "src/app.js", line: 2, type: "+" });
  assert.equal(jump.pane, "diff");
  assert.ok(jump.index > 0, "the jumped line is not the top row");
  assert.equal(s.diffCursor, jump.index);
  const row = s.diffRows[jump.index];
  assert.ok(row.newLine === 2 || row.oldLine === 2, "the position names the annotated line");
});

test("session: a failed reload keeps the old snapshot and reports the error", async () => {
  let fail = false;
  const s = new ReviewSession(stubGateway({
    snapshot: async () => {
      if (fail) throw new Error("git diff failed");
      return { branch: "main", paths: [], nameStatus: "M\0src/app.js\0", diff: SAMPLE, untracked: [] };
    },
  }));
  await s.open(SOURCE, "unstaged");
  const before = s.files;
  fail = true;
  await s.reload();
  assert.equal(s.error, "git diff failed");
  assert.equal(s.files, before, "previous data stays");
  assert.equal(s.loading, false);
  assert.equal(s.refreshing, false);
  fail = false;
  await s.reload();
  assert.equal(s.error, null);
});

test("session: reload names annotated files that left the snapshot", async () => {
  let drop = false;
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({
      branch: "main", paths: [], nameStatus: drop ? "" : "M\0src/app.js\0A\0b.js\0",
      diff: drop ? "" : SAMPLE + SAMPLE_B, untracked: [],
    }),
  }));
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "b.js", line: 1, type: "+" }, "keep me");
  drop = true;
  await s.reload();
  assert.deepEqual(s.lostFiles, ["b.js"]);
  assert.equal(s.annotations.size, 1, "the annotation is kept");
});

test("session: an unreadable file shows a placeholder, not silent empty content", async () => {
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: [], nameStatus: "", diff: "", untracked: [["big.bin", null]], unreadable: ["big.bin"] }),
  }));
  await s.open(SOURCE, "unstaged");
  assert.equal(s.selected, "big.bin");
  assert.deepEqual(s.diffRows.map((r) => r.kind), ["unreadable"]);
});

test("session: a lazy file that cannot be read becomes unreadable on select", async () => {
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: ["a.txt", "big.txt"], nameStatus: "", diff: "", untracked: [] }),
    content: async (_source, path) => {
      if (path === "big.txt") throw new Error("too large");
      return "one\n";
    },
  }));
  await s.open(SOURCE, "all");
  await s.select("big.txt");
  assert.ok(s.unreadable.has("big.txt"));
  assert.deepEqual(s.diffRows.map((r) => r.kind), ["unreadable"]);
});

test("syntax: every file gets a lexer, unknown extensions fall back", () => {
  assert.equal(languageOf("a.yaml"), "yaml");
  assert.equal(languageOf("a.yml"), "yaml");
  assert.equal(languageOf("a.json"), "json");
  assert.equal(languageOf("a.sql"), "sql");
  assert.equal(languageOf("a.unknownext"), "generic");
  assert.equal(languageOf("LICENSE"), "generic");
  const runs = tokenizeLine('x = "hi" # note', "generic").runs;
  assert.ok(runs.some((r) => r.kind === "string"));
  assert.ok(runs.some((r) => r.kind === "comment"));
  const sql = tokenizeLine("select * from t -- note", "sql").runs;
  assert.equal(sql[0].kind, "keyword");
  assert.ok(sql.some((r) => r.kind === "comment"));
});

// ----- regression: side-correct comments, ranges, paths, non-text files -----

const SIDE_DIFF = [
  "diff --git a/a.js b/a.js",
  "@@ -1,3 +1,2 @@",
  " line one",
  "-line two",
  " line three",
  "",
].join("\n");

function sideGateway() {
  return stubGateway({
    snapshot: async () => ({ branch: "main", paths: [], nameStatus: "M\0a.js\0", diff: SIDE_DIFF, untracked: [] }),
  });
}

test("session: a '-' note reads once on its own side, not the context's new number", async () => {
  const s = new ReviewSession(sideGateway());
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "a.js", line: 2, type: "-" }, "note on deleted line");
  const comments = s.diffRows.filter((r) => r.kind === "comment");
  assert.equal(comments.length, 1, "not doubled after the context row of the same new number");
  const keys = comments.map((r) => s.rowKey(r));
  assert.equal(new Set(keys).size, keys.length, "comment row keys stay unique");
});

test("session: collapsed view keeps a '-' note at its deletion point", async () => {
  const s = new ReviewSession(sideGateway());
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "a.js", line: 2, type: "-" }, "deleted note");
  s.toggleView("collapsed");
  const comments = s.diffRows.filter((r) => r.kind === "comment");
  assert.equal(comments.length, 1, "the '-' note stays visible in collapsed view");
  assert.equal(comments[0].text, "deleted note");
});

test("session: hunk expansion on a deleted line quotes the old side", async () => {
  const diff = [
    "diff --git a/b.js b/b.js",
    "@@ -10,4 +10,3 @@",
    " ctx",
    "-gone",
    "-gone2",
    " ctx2",
    "",
  ].join("\n");
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: [], nameStatus: "M\0b.js\0", diff, untracked: [] }),
  }));
  await s.open(SOURCE, "unstaged");
  s.annotate({ file: "b.js", line: 11, type: "-" }, "fix this hunk");
  const a = s.annotations.list()[0];
  assert.equal(a.endLine, 13, "the range end is the hunk's old-side last line");
  const out = s.message();
  assert.ok(out.includes("## b.js:11-13 (-)"), "header spans the old-side range");
  assert.ok(out.includes("gone\ngone2"), "both deleted lines are quoted");
});

test("session: binary and mode-only files show a notice, not 'no changes'", async () => {
  const bin = "diff --git a/img.png b/img.png\nindex 111..222 100644\nBinary files a/img.png and b/img.png differ\n";
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: [], nameStatus: "M\0img.png\0", diff: bin, untracked: [] }),
  }));
  await s.open(SOURCE, "unstaged");
  assert.deepEqual(s.diffRows.map((r) => r.kind), ["notice"]);
  const mode = "diff --git a/f b/f\nold mode 100644\nnew mode 100755\n";
  const t = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: [], nameStatus: "M\0f\0", diff: mode, untracked: [] }),
  }));
  await t.open(SOURCE, "unstaged");
  assert.deepEqual(t.diffRows.map((r) => r.kind), ["notice"]);
});

test("session: moving in an empty tree keeps the cursor at 0", async () => {
  const s = new ReviewSession(stubGateway({
    snapshot: async () => ({ branch: "main", paths: [], nameStatus: "", diff: "", untracked: [] }),
  }));
  await s.open(SOURCE, "unstaged");
  s.pane = "tree";
  await s.move(-1);
  assert.equal(s.treeCursor, 0);
});
