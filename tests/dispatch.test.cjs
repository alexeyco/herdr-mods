// dispatch.test.cjs: the View's key dispatch against stubbed gpui/Herdr.
// Proves q closes, a opens the comment input and Enter stores the comment,
// without a window: elements are chainable proxies, host calls are recorded.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const MOD = path.join(__dirname, "..", "mods", "revue");
const FILES = [
  "core/settings.js", "core/diff.js", "core/tree.js", "core/annotations.js",
  "core/keys.js", "core/file-icons.js", "core/syntax.js", "core/session.js",
  "adapters/git.js", "adapters/file-icons.js", "adapters/herdr.js",
  "ui/kit.js", "ui/render.js", "main.js",
];
const source = FILES.map((f) =>
  fs.readFileSync(path.join(MOD, f), "utf8")
    .replace(/^import[\s\S]*?from\s+"[^"]+";/gm, "")
    .replace(/^export default /gm, "")
    .replace(/^export /gm, ""),
).join("\n");

const SAMPLE = [
  "diff --git a/a.js b/a.js",
  "@@ -1,2 +1,2 @@",
  " const x = 1;",
  "-const y = 2;",
  "+const y = 3;",
  "",
].join("\n");

function element() {
  const e = {};
  let proxy;
  const handler = {
    get: (t, k) => {
      if (k in t) return t[k];
      return (...args) => {
        if (k === "when") {
          if (args[0]) args[1](proxy);
          return proxy;
        }
        return proxy;
      };
    },
  };
  proxy = new Proxy(e, handler);
  return proxy;
}

const calls = { closed: [], notified: [], sent: [], scrolled: [] };
let keyboard = false;
const cx = {
  focus_handle: () => ({ focus: () => { keyboard = true; }, is_focused: () => keyboard, release: () => true }),
  spawn: (fn) => Promise.resolve(fn(cx)),
  timer: { after: (ms, fn) => fn(cx), every: () => {} },
  notify: () => calls.notified.push(1),
  stop_propagation: () => {},
};
const inputStates = [];
const sandbox = {
  console,
  // gpui-kit / gpui-base
  View: class View {},
  div: element, h_flex: element, v_flex: element, list: element, v_virtual_list: element,
  Scrollbar: { vertical: element }, svg: element, image: element,
  InputState: {
    new: (opts) => {
      const st = {
        _v: opts?.value ?? "", handlers: {},
        on: (ev, fn) => { st.handlers[ev] = fn; },
        focus: () => { keyboard = true; }, blur: () => {}, release: () => true,
        value: () => st._v, set_value: (v) => { st._v = v; },
      };
      inputStates.push(st);
      return st;
    },
  },
  Input: { new: element },
  VirtualListScrollHandle: { new: () => ({ scroll_to_item: (i) => calls.scrolled.push(i) }) },
  ScrollHandle: { new: () => ({ scroll_to_item: () => {}, offset: () => ({ x: 0, y: 0 }) }) },
  // herdr
  props: () => ({ overlay: "ov1" }),
  checking: () => true,
  theme: () => new Proxy({}, { get: () => "#101014" }),
  settings: () => ({}),
  focused: () => ({ tab: "t1", space: "s1", cwd: "/repo" }),
  agents: () => [{ address: "a1", tab: "t1" }],
  spaces: () => [{ id: "s1", machine: null, folder: "/repo", tabs: [] }],
  panes: () => [],
  exec: async () => ({ code: 0, stdout: SAMPLE, stderr: "" }),
  readTextFile: async () => null,
  appHome: () => "/tmp/herdr-app",
  watchFolder: async () => [],
  hc: async (args) => { calls.sent.push(args); return { code: 0, stdout: "", stderr: "" }; },
  notify: (n) => calls.notified.push(n),
  closeOverlay: (id) => calls.closed.push(id),
  run: () => {},
  shared: () => null,
  nextCommand: () => new Promise(() => {}),
  setShared: () => {},
};
vm.createContext(sandbox);
vm.runInContext(source + "\n;const ui = { header, body, statusBar, modal };\n;globalThis.Revue = Revue;", sandbox, { filename: "revue-dispatch.js" });

async function openedView() {
  calls.closed.length = 0;
  calls.notified.length = 0;
  calls.sent.length = 0;
  calls.scrolled.length = 0;
  const view = new sandbox.Revue();
  view.init({}, cx);
  await view.start(cx);
  return view;
}

test("dispatch: q closes the overlay with no annotations", async () => {
  const view = await openedView();
  assert.equal(view.s.selected, "a.js");
  view.key({ keystroke: "q", modifiers: {} }, cx);
  await Promise.resolve();
  assert.deepEqual(calls.closed, ["ov1"]);
});

test("dispatch: a opens the input, Enter stores the comment on the cursor line", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  view.s.diffCursor = view.s.lineRows().find(({ r }) => r.type === "+").i;
  view.key({ keystroke: "a", modifiers: {} }, cx);
  assert.ok(view.editing, "inline editor opens");
  assert.equal(view.editing.target.line, 2);
  const state = view.editState;
  state.set_value("rename this");
  state.handlers.submit({}, cx);
  assert.equal(view.editing, null);
  assert.equal(view.s.annotations.size, 1);
  assert.equal(view.s.annotations.list()[0].text, "rename this");
  assert.equal(view.s.annotations.list()[0].line, 2);
  assert.ok(view.s.diffRows.some((r) => r.kind === "comment"), "saved comment reads inline at once");
});

test("dispatch: A opens the file-level editor at the top of the window", async () => {
  const view = await openedView();
  view.key({ keystroke: "shift-a", modifiers: {} }, cx);
  assert.ok(view.editing);
  assert.equal(view.editing.target.line, 0);
  assert.equal(view.editWindowRow(), 0);
  view.editState.set_value("whole file note");
  view.editState.handlers.submit({}, cx);
  assert.equal(view.s.diffRows[0].kind, "comment");
  assert.ok(view.s.diffRows[0].file);
});

test("dispatch: q with annotations sends one message then closes", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "rename this");
  view.key({ keystroke: "q", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.sent.length, 1);
  assert.equal(calls.sent[0][0], "send");
  assert.ok(calls.sent[0][2].includes("## a.js:2 (+)"));
  assert.ok(calls.closed.includes("ov1"));
});

test("dispatch: every modal kind renders without a window", async () => {
  const view = await openedView();
  const kinds = [
    () => { view.modal = { kind: "picker", state: sandbox.InputState.new({}) }; },
    () => { view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note"); view.modal = { kind: "list", cursor: 0 }; },
    () => { view.modal = { kind: "info" }; },
    () => { view.modal = { kind: "help" }; },
    () => { view.modal = { kind: "confirm", text: "Discard 1 comment(s)?", action: "discard" }; },
  ];
  for (const set of kinds) {
    set();
    view.render(cx);
  }
  view.modal = null;
  view.render(cx);
});

test("dispatch: Esc cancels only the inline editor, never the review", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  view.key({ keystroke: "a", modifiers: {} }, cx);
  assert.ok(view.editing);
  const cursorBefore = view.s.diffCursor;
  view.key({ keystroke: "j", modifiers: {} }, cx);
  assert.equal(view.s.diffCursor, cursorBefore, "keymap does not steal keys from the editor");
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.equal(view.editing, null, "Esc cancels only the inline editor");
  assert.deepEqual(calls.closed, [], "review stays open");
  assert.equal(view.s.annotations.size, 0);
});

test("dispatch: Tab flips the pane and reveals its cursor", async () => {
  const view = await openedView();
  assert.equal(view.s.pane, "tree");
  view.key({ keystroke: "tab", modifiers: {} }, cx);
  assert.equal(view.s.pane, "diff");
  assert.ok(calls.scrolled.length > 0, "cursor revealed in the new pane");
  view.key({ keystroke: "tab", modifiers: {} }, cx);
  assert.equal(view.s.pane, "tree");
});

test("dispatch: Esc is inert in popups and at top level", async () => {
  const view = await openedView();
  view.key({ keystroke: "?", key_char: "?", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "help");
  view.render(cx);
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "help", "Esc does not close popups");
  view.closeModal();
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.deepEqual(calls.closed, [], "Esc never closes the review");
});
