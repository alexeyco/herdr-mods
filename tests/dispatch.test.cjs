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
  "core/settings.js", "core/diff.js", "core/layout.js", "core/tree.js", "core/annotations.js",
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
  "diff --git a/b.js b/b.js",
  "@@ -1,1 +1,1 @@",
  "-const z = 1;",
  "+const z = 2;",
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
        if (k === "track_focus") {
          args[0].tracked = true;
          return proxy;
        }
        return proxy;
      };
    },
  };
  proxy = new Proxy(e, handler);
  return proxy;
}

const calls = { closed: [], notified: [], sent: [], scrolled: [], stopped: [] };
let keyboard = false;
let focusCalls = 0;
const handles = [];
const pendingTimers = [];
function flushTimers() {
  while (pendingTimers.length) pendingTimers.shift()(cx);
}
// Tests override these to drive failures and holds; null is the happy path.
let execImpl = null;
let hcImpl = null;
const cx = {
  focus_handle: () => {
    const h = {
      focused: false,
      tracked: false,
      focus: () => {
        // The host ignores focus() until an element tracks the handle:
        // focusing before the first render is a no-op, not an error.
        if (!h.tracked) return;
        handles.forEach((x) => { x.focused = false; }); h.focused = true; keyboard = true; focusCalls++;
      },
      is_focused: () => h.focused,
      release: () => true,
    };
    handles.push(h);
    return h;
  },
  spawn: (fn) => Promise.resolve(fn(cx)),
  timer: { after: (ms, fn) => { pendingTimers.push(fn); return pendingTimers.length; }, every: () => {} },
  notify: () => calls.notified.push(1),
  stop_propagation: () => calls.stopped.push(1),
};
const sandbox = {
  console,
  // gpui-kit / gpui-base
  View: class View {},
  div: element, h_flex: element, v_flex: element, list: element, v_virtual_list: element,
  h_resizable: element, resizable_panel: element,
  Scrollbar: { vertical: element }, svg: element, image: element,
  InputState: {
    new: (opts) => {
      const st = {
        _v: opts?.value ?? "", handlers: {},
        on: (ev, fn) => { st.handlers[ev] = fn; },
        focus: () => { keyboard = true; }, blur: () => {}, release: () => true,
        value: () => st._v, set_value: (v) => { st._v = v; },
      };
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
  exec: async (cmd, args) => {
    if (execImpl) return execImpl(cmd, args);
    const a = args ?? [];
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    if (a.includes("--show-toplevel")) return { code: 0, stdout: "/repo\n", stderr: "" };
    if (a.includes("ls-files")) return { code: 0, stdout: "", stderr: "" };
    return { code: 0, stdout: SAMPLE, stderr: "" };
  },
  readTextFile: async () => null,
  appHome: () => "/tmp/herdr-app",
  watchFolder: async () => [],
  hc: async (args) => {
    calls.sent.push(args);
    return hcImpl ? hcImpl(args) : { code: 0, stdout: "", stderr: "" };
  },
  notify: (n) => calls.notified.push(n),
  closeOverlay: (id) => calls.closed.push(id),
  run: () => {},
  shared: () => null,
  nextCommand: () => new Promise(() => {}),
};
vm.createContext(sandbox);
vm.runInContext(
  source
  + "\n;const ui = { header, body, statusBar, modal, errorPanel };"
  + "\n;globalThis.Revue = Revue;"
  + "\n;globalThis.__git = { readFile, loadDiff, currentBranch, untrackedFiles, trackedFiles, resolveRoot };",
  sandbox,
  { filename: "revue-dispatch.js" },
);

async function openedView() {
  calls.closed.length = 0;
  calls.notified.length = 0;
  calls.sent.length = 0;
  calls.scrolled.length = 0;
  calls.stopped.length = 0;
  const view = new sandbox.Revue();
  view.init({}, cx);
  await view.start(cx);
  view.render(cx);
  flushTimers();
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

test("dispatch: a second q while sending does not send twice", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note");
  let resolveSend;
  hcImpl = () => new Promise((r) => { resolveSend = r; });
  view.key({ keystroke: "q", modifiers: {} }, cx);
  assert.equal(view.sending, true);
  view.key({ keystroke: "q", modifiers: {} }, cx);
  view.key({ keystroke: "shift-r", modifiers: {} }, cx);
  assert.equal(calls.sent.length, 1);
  assert.equal(view.modal, null, "reload waits too");
  resolveSend({ code: 0, stdout: "", stderr: "" });
  await new Promise((r) => setImmediate(r));
  assert.equal(view.sending, false);
  assert.ok(calls.closed.includes("ov1"));
  hcImpl = null;
});

test("dispatch: every modal kind renders without a window", async () => {
  const view = await openedView();
  const kinds = [
    () => { view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note"); view.modal = { kind: "list", cursor: 0 }; },
    () => { view.modal = { kind: "info" }; },
    () => { view.modal = { kind: "confirm", text: "Discard 1 comment(s)?", action: "discard" }; },
  ];
  for (const set of kinds) {
    set();
    view.render(cx);
  }
  view.modal = null;
  view.s.error = "boom";
  view.render(cx);
  view.s.error = null;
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

test("dispatch: the review takes the keyboard only after the first layout", async () => {
  const view = new sandbox.Revue();
  view.init({}, cx);
  await view.start(cx);
  assert.equal(view.handle.is_focused(), false, "focus before any render is a no-op");
  view.render(cx);
  flushTimers();
  assert.ok(view.handle.is_focused(), "the post-layout timer takes the keyboard");
});

test("dispatch: diff heights are one number unwrapped and a cached array wrapped", async () => {
  const view = await openedView();
  assert.equal(typeof view.diffHeights(view.s, 80), "number");
  view.s.view.wrap = true;
  const a = view.diffHeights(view.s, 80);
  assert.ok(Array.isArray(a));
  assert.equal(a.length, view.s.diffRows.length);
  assert.equal(view.diffHeights(view.s, 80), a, "same rows and width: the cached array");
  assert.notEqual(view.diffHeights(view.s, 40), a, "a new width remeasures");
});

test("dispatch: ctrl-p flips the pane and reveals its cursor", async () => {
  const view = await openedView();
  assert.equal(view.s.pane, "tree");
  view.key({ keystroke: "ctrl-p", modifiers: {} }, cx);
  assert.equal(view.s.pane, "diff");
  assert.ok(calls.scrolled.length > 0, "cursor revealed in the new pane");
  view.key({ keystroke: "ctrl-p", modifiers: {} }, cx);
  assert.equal(view.s.pane, "tree");
});

test("dispatch: Tab is unbound, the window keeps it", async () => {
  const view = await openedView();
  view.key({ keystroke: "tab", modifiers: {} }, cx);
  assert.equal(view.s.pane, "tree");
});

test("dispatch: Esc closes the mod's popups but never the review", async () => {
  const view = await openedView();
  view.key({ keystroke: "i", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "info");
  view.render(cx);
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.equal(view.modal, null, "Esc closes the popup");
  assert.deepEqual(calls.closed, [], "the review stays open");
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.deepEqual(calls.closed, [], "top-level Esc is inert");
});

test("dispatch: Esc cancels the discard confirmation, annotations survive", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "keep");
  view.key({ keystroke: "shift-q", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "confirm");
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.equal(view.modal, null);
  assert.equal(view.s.annotations.size, 1);
  assert.deepEqual(calls.closed, []);
});

test("dispatch: Enter confirms the discard and closes", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "gone");
  view.key({ keystroke: "shift-q", modifiers: {} }, cx);
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  assert.equal(view.s.annotations.size, 0);
  assert.deepEqual(calls.closed, ["ov1"]);
  assert.equal(calls.sent.length, 0, "nothing is sent");
});

test("dispatch: the focus command takes the keyboard only from elsewhere", async () => {
  const view = await openedView();
  keyboard = false;
  view.handle.focused = false;
  const before = focusCalls;
  view.command("focus");
  assert.ok(view.handle.is_focused(), "pane.go's focus command is answered");
  assert.equal(focusCalls, before + 1);
  view.command("focus");
  assert.equal(focusCalls, before + 1, "an already focused handle is not re-focused: no focus feedback loop");
});

test("dispatch: shift-p is unbound, the picker is gone", async () => {
  const view = await openedView();
  view.key({ keystroke: "shift-p", modifiers: {} }, cx);
  assert.equal(view.modal, null);
});

test("dispatch: a failed snapshot shows the error panel, Enter retries", async () => {
  execImpl = (cmd, args) => {
    const a = args ?? [];
    if (a.includes("--show-toplevel")) return { code: 0, stdout: "/repo\n", stderr: "" };
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    throw new Error("git diff failed");
  };
  const view = await openedView();
  assert.ok(view.s.error, "the failure is reported, not stranded on Loading");
  assert.equal(view.s.loading, false);
  view.render(cx);
  execImpl = null;
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(view.s.error, null);
  assert.equal(view.s.selected, "a.js");
});

test("dispatch: leaving the error panel with annotations asks first", async () => {
  execImpl = (cmd, args) => {
    const a = args ?? [];
    if (a.includes("--show-toplevel")) return { code: 0, stdout: "/repo\n", stderr: "" };
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    throw new Error("git diff failed");
  };
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "worth keeping");
  view.key({ keystroke: "q", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "confirm", "q does not drop annotations silently");
  assert.deepEqual(calls.closed, []);
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.equal(view.modal, null);
  assert.equal(view.s.annotations.size, 1);
  view.key({ keystroke: "q", modifiers: {} }, cx);
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  assert.deepEqual(calls.closed, ["ov1"]);
  assert.equal(view.s.annotations.size, 0);
  execImpl = null;
});

test("git: a failed or oversized read throws instead of returning empty output", async () => {
  const { readFile, loadDiff } = sandbox.__git;
  await assert.rejects(() => readFile("/repo", "big.bin", null), /1 MiB/);
  execImpl = () => ({ code: 1, stdout: "", stderr: "fatal: not a git repository" });
  await assert.rejects(() => loadDiff("/repo", null, "unstaged"), /not a git repository/);
  execImpl = () => ({ code: 0, stdout: "x".repeat(8 * 1024 * 1024), stderr: "" });
  await assert.rejects(() => loadDiff("/repo", null, "unstaged"), /8 MiB/);
  execImpl = null;
});

test("dispatch: Enter in the annotations list jumps to the line and reveals it", async () => {
  const view = await openedView();
  assert.equal(view.s.selected, "a.js");
  view.s.annotate({ file: "b.js", line: 1, type: "+" }, "note");
  view.key({ keystroke: "shift-2", key_char: "@", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "list");
  calls.scrolled.length = 0;
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(view.modal, null);
  assert.equal(view.s.selected, "b.js");
  assert.ok(calls.scrolled.length > 0, "the jumped line is scrolled into view");
  assert.ok(view.handle.is_focused(), "the keyboard returns to the review");
});

test("dispatch: opening another file closes a stale comment editor", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  view.key({ keystroke: "a", modifiers: {} }, cx);
  assert.ok(view.editing);
  view.hooks().onTreeClick("b.js", cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(view.editing, null, "an editor left behind by a file switch would eat every key");
  assert.equal(view.s.selected, "b.js");
  view.render(cx);
});

test("dispatch: an open popup keeps every key from the host", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "keep");
  view.key({ keystroke: "i", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "info");
  calls.stopped.length = 0;
  view.key({ keystroke: "q", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "info", "q over a popup does not quit");
  assert.ok(calls.stopped.length > 0, "and it never reaches the host");
  assert.deepEqual(calls.closed, [], "the overlay stays open");
});

test("dispatch: the error panel owns the keyboard and answers the mode keys", async () => {
  execImpl = (cmd, args) => {
    const a = args ?? [];
    if (a.includes("--show-toplevel")) return { code: 0, stdout: "/repo\n", stderr: "" };
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    throw new Error("git diff failed");
  };
  const view = await openedView();
  assert.ok(view.s.error);
  calls.stopped.length = 0;
  view.key({ keystroke: "z", modifiers: {} }, cx);
  assert.ok(calls.stopped.length > 0, "nothing escapes while unsent annotations are on screen");
  view.key({ keystroke: "2", modifiers: {} }, cx);
  assert.equal(view.s.filter, "staged", "the modes answer: an oversized diff can be narrowed");
  execImpl = null;
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(view.s.error, null);
});

test("dispatch: Q with no annotations closes without a confirmation", async () => {
  const view = await openedView();
  view.key({ keystroke: "shift-q", modifiers: {} }, cx);
  assert.equal(view.modal, null, "nothing to discard: no ritual");
  assert.deepEqual(calls.closed, ["ov1"]);
});

test("dispatch: page movement sizes by the measured panel", async () => {
  const view = await openedView();
  assert.equal(view.pageRows(), 20, "before the first measurement: twenty rows stand in");
  view.size = { height: 60 + 28 * 21 };
  assert.equal(view.pageRows(), 28, "one page of the rows that fit");
});

test("dispatch: submitting an emptied editor removes the comment", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  view.s.diffCursor = view.s.lineRows().find(({ r }) => r.type === "+").i;
  view.key({ keystroke: "a", modifiers: {} }, cx);
  view.editState.set_value("note");
  view.editState.handlers.submit({}, cx);
  assert.equal(view.s.annotations.size, 1);
  view.key({ keystroke: "a", modifiers: {} }, cx);
  assert.equal(view.editState.value(), "note", "the editor opens prefilled");
  view.editState.set_value("");
  view.editState.handlers.submit({}, cx);
  assert.equal(view.s.annotations.size, 0, "an emptied editor means remove");
});

test("dispatch: the left arrow answers the diff too", async () => {
  const view = await openedView();
  view.s.pane = "tree";
  view.key({ keystroke: "left", modifiers: {} }, cx);
  assert.equal(view.s.pane, "diff");
});
