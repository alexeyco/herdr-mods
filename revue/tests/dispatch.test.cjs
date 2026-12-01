// dispatch.test.cjs: the View's key dispatch against stubbed gpui/Herdr.
// Proves a opens the comment input and Enter stores the comment, and that
// nothing inside the review closes it, without a window: elements are chainable
// proxies, host calls are recorded.
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const MOD = path.join(__dirname, "..", "mods", "revue");
const FILES = [
  "core/settings.js", "core/source.js", "core/diff.js", "core/layout.js", "core/tree.js", "core/annotations.js",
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
// Tests set these before openedView: a focused() override and the shared
// store (the draft lives there).
let focusedImpl = null;
let sharedStore = {};
let keysImpl = null;
let agentsImpl = null;
let vpHeight = 600;
const handles = [];
const pendingTimers = [];
function flushTimers() {
  while (pendingTimers.length) pendingTimers.shift()(cx);
}
// Tests override these to drive failures and holds; null is the happy path.
let execImpl = null;
let hcImpl = null;
let nextCommandImpl = null;
let readTextImpl = null;
let watchImpl = null;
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
  VirtualListScrollHandle: { new: () => ({ scroll_to_item: (i) => calls.scrolled.push(i), offset: () => ({ x: 0, y: 0 }), viewport_size: () => ({ width: 800, height: vpHeight }), content_size: () => ({ width: 800, height: 6000 }) }) },
  ScrollHandle: { new: () => ({ scroll_to_item: () => {}, offset: () => ({ x: 0, y: 0 }) }) },
  // herdr
  checking: () => true,
  theme: () => new Proxy({}, { get: () => "#101014" }),
  settings: () => ({}),
  focused: () => focusedImpl ? focusedImpl() : ({ tab: "t1", space: "s1", cwd: "/repo" }),
  agents: () => agentsImpl ? agentsImpl() : [{ address: "a1", tab: "t1", space: "s1", space_name: "revue", tab_name: "1", tab_index: 1 }],
  spaces: () => {
    const shown = focusedImpl ? focusedImpl().space : "s1";
    return [
      { id: "s1", machine: null, folder: "/spacefolder", active: shown === "s1", tabs: [{ id: "t1", active: false }, { id: "tR-s1", active: true }] },
      { id: "s9", machine: null, folder: "/spacefolder", active: shown === "s9", tabs: [{ id: "tR-s9", active: true }] },
    ];
  },
  panes: () => [
    { pane: "pA", mod: null, terminal: "term1", tab: "t1", cwd: "/repo", focused: false },
    { pane: "pR", mod: "revue", tab: "tR-" + (focusedImpl ? focusedImpl().space : "s1"), focused: true },
  ],
  exec: async (cmd, args, options) => {
    if (execImpl) return execImpl(cmd, args, options);
    const a = args ?? [];
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    if (a.includes("--show-toplevel")) return { code: 0, stdout: (options?.cwd ?? "/repo") + "\n", stderr: "" };
    if (a.includes("ls-files")) return { code: 0, stdout: "", stderr: "" };
    return { code: 0, stdout: SAMPLE, stderr: "" };
  },
  readTextFile: async (p, o) => readTextImpl ? readTextImpl(p, o) : null,
  appHome: () => "/tmp/herdr-app",
  watchFolder: async () => watchImpl ? watchImpl() : [],
  hc: async (args) => {
    calls.sent.push(args);
    return hcImpl ? hcImpl(args) : { code: 0, stdout: "", stderr: "" };
  },
  notify: (n) => calls.notified.push(n),
  run: () => {},
  shared: (k) => sharedStore[k] ?? null,
  setShared: (k, v) => { sharedStore[k] = v; },
  keys: () => keysImpl ? keysImpl() : [],
  nextCommand: () => nextCommandImpl ? nextCommandImpl() : new Promise(() => {}),
};
vm.createContext(sandbox);
vm.runInContext(
  source
  + "\n;const ui = { body, statusBar, modal, errorPanel };"
  + "\n;globalThis.Revue = Revue;"
  + "\n;globalThis.__paneKey = paneKey;"
  + "\n;globalThis.__gateway = createGateway;"
  + "\n;globalThis.__git = { readFile, loadDiff, currentBranch, untrackedFiles, trackedFiles, resolveRoot };",
  sandbox,
  { filename: "revue-dispatch.js" },
);

async function openedView({ draft = null, source = null, focus = null } = {}) {
  sharedStore = { "revue.draft": draft, "revue.source": source };
  focusedImpl = focus;
  vpHeight = 600;
  keyboard = false;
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

test("dispatch: closing with nothing to send ends the pass and clears the draft", async () => {
  const view = await openedView();
  view.s.reviewed.add("a.js");
  view.s.syncDraft();
  assert.ok(sharedStore["revue.draft"]);
  await view.close();
  assert.equal(calls.sent.length, 0);
  assert.equal(sharedStore["revue.draft"], null, "marks end with the pass");
});

test("dispatch: closing the tab delivers the annotations", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "rename this");
  await view.close();
  assert.equal(calls.sent.length, 1);
  assert.equal(calls.sent[0][0], "send");
  assert.ok(calls.sent[0][2].includes("## a.js:2 (+)"));
  assert.equal(sharedStore["revue.draft"], null, "delivered notes do not resurrect");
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
  view.editState.set_value("whole file note");
  view.editState.handlers.submit({}, cx);
  assert.equal(view.s.diffRows[0].kind, "comment");
  assert.ok(view.s.diffRows[0].file);
});

test("dispatch: close clears the draft before the send settles, so notes never re-send", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note");
  let resolveSend;
  hcImpl = () => new Promise((r) => { resolveSend = r; });
  const closing = view.close();
  assert.equal(sharedStore["revue.draft"], null, "cleared while the copy is still alive");
  resolveSend({ code: 0, stdout: "", stderr: "" });
  await closing;
  assert.equal(calls.sent.length, 1);
  hcImpl = null;
  const again = await openedView();
  assert.equal(again.s.annotations.size, 0, "reopen starts empty");
  await again.close();
  assert.equal(calls.sent.length, 0, "nothing is sent a second time");
});

test("dispatch: a failed send on close keeps the draft for the next open", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note");
  view.s.syncDraft();
  hcImpl = () => ({ code: 1, stdout: "", stderr: "agent gone" });
  await view.close();
  assert.equal(calls.sent.length, 1, "the send was attempted");
  assert.equal(sharedStore["revue.draft"].state.annotations[0].text, "note", "the notes survive");
  hcImpl = null;
});

test("dispatch: close keeps the draft when the agent is no longer alive", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note");
  view.s.syncDraft();
  view.s.source.agent = "dead-address";
  await view.close();
  assert.equal(calls.sent.length, 0);
  assert.equal(sharedStore["revue.draft"].state.annotations[0].text, "note");
});

test("dispatch: every modal kind renders without a window", async () => {
  const view = await openedView();
  const kinds = [
    () => { view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note"); view.modal = { kind: "list", cursor: 0 }; },
    () => { view.modal = { kind: "info" }; },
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

test("dispatch: the editor sits under the green side, not the red with the same number", async () => {
  execImpl = (cmd, args) => {
    const a = args ?? [];
    if (a.includes("--show-toplevel")) return { code: 0, stdout: "/repo\n", stderr: "" };
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    return { code: 0, stdout: "diff --git a/a.js b/a.js\n@@ -268,1 +268,1 @@\n-old\n+new\n", stderr: "" };
  };
  const view = await openedView();
  execImpl = null;
  view.s.pane = "diff";
  view.s.diffCursor = view.s.lineRows().find(({ r }) => r.type === "+").i;
  view.key({ keystroke: "a", modifiers: {} }, cx);
  assert.equal(view.editing.target.type, "+");
  const range = sandbox.editWindowRange(view.s.diffRows, view.editing.target, view.s.selected, 0, 600, 21, 21);
  assert.equal(range.at, 1, "the target is the green row, not the red (index 0)");
  assert.equal(range.from, 0, "the window starts at the visible top, no recentering");
  assert.ok(range.to > range.at, "the editor slot fits after the target");
});

test("dispatch: wrap renders every row without throwing", async () => {
  const view = await openedView();
  view.s.view.wrap = true;
  view.render(cx);
  assert.ok(view.s.diffRows.length > 0);
  view.s.view.lineNumbers = false;
  view.render(cx);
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
  view.key({ keystroke: "ctrl-p", modifiers: {} }, cx);
  assert.equal(view.s.pane, "tree");
});

test("dispatch: moving inside the visible area does not scroll", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  calls.scrolled.length = 0;
  view.key({ keystroke: "down", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.scrolled.length, 0, "a visible cursor stays put");
});

test("dispatch: a cursor below the viewport scrolls, keeping a spare row", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  vpHeight = 40;
  calls.scrolled.length = 0;
  view.key({ keystroke: "down", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.ok(calls.scrolled.length > 0, "off-screen cursor is revealed");
});

test("dispatch: opening and cancelling the editor near the bottom never scrolls", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  vpHeight = 40;
  view.s.diffCursor = view.s.diffRows.length - 1;
  calls.scrolled.length = 0;
  view.key({ keystroke: "a", modifiers: {} }, cx);
  flushTimers();
  assert.equal(calls.scrolled.length, 0, "opening the editor keeps the view");
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.equal(calls.scrolled.length, 0, "cancelling keeps the view too");
});

test("dispatch: leaving a comment does not move the scroll", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  view.s.diffCursor = view.s.lineRows().find(({ r }) => r.type === "+").i;
  view.key({ keystroke: "a", modifiers: {} }, cx);
  view.editState.set_value("note");
  calls.scrolled.length = 0;
  view.editState.handlers.submit({}, cx);
  assert.equal(calls.scrolled.length, 0, "submit keeps the view where it was");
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

test("dispatch: R reloads at once and keeps the annotations", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "keep");
  view.key({ keystroke: "shift-r", modifiers: {} }, cx);
  assert.equal(view.modal, null, "no confirmation: reload is immediate");
  await new Promise((r) => setImmediate(r));
  assert.equal(view.s.annotations.size, 1);
  assert.equal(view.s.error, null);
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

test("dispatch: closing on the error panel still delivers the annotations", async () => {
  execImpl = (cmd, args) => {
    const a = args ?? [];
    if (a.includes("--show-toplevel")) return { code: 0, stdout: "/repo\n", stderr: "" };
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    throw new Error("git diff failed");
  };
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "worth keeping");
  await view.close();
  assert.equal(calls.sent.length, 1, "the notes reach the agent even when the snapshot is broken");
  assert.equal(sharedStore["revue.draft"], null);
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

test("git: untracked contents read in parallel, one failure does not sink the rest", async () => {
  const g = sandbox.__gateway();
  execImpl = (cmd, args) => {
    const a = args ?? [];
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    if (a.includes("--others")) return { code: 0, stdout: "a\0b\0", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  const started = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  readTextImpl = async (p) => {
    started.push(p);
    await gate;
    return p.endsWith("/a") ? "A" : null;
  };
  try {
    const snapP = g.snapshot({ root: "/repo", machine: null }, "unstaged", true);
    await new Promise((r) => setImmediate(r));
    assert.equal(started.length, 2, "both reads are in flight before either settles");
    release();
    const snap = await snapP;
    assert.deepEqual(snap.untracked, [["a", "A"], ["b", null]]);
    assert.deepEqual(snap.unreadable, ["b"]);
  } finally {
    release();
    execImpl = null;
    readTextImpl = null;
  }
});

test("git: an oversized multi-byte read is caught by bytes, not UTF-16 units", async () => {
  const { loadDiff } = sandbox.__git;
  // 2.8M three-byte chars = 8.4 MB > 8 MiB, but only 2.8M UTF-16 units, so a
  // character-count check would let the host-truncated diff through.
  execImpl = () => ({ code: 0, stdout: "中".repeat(2800000), stderr: "" });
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

test("dispatch: Esc closes the annotation list", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note");
  view.key({ keystroke: "shift-2", key_char: "@", modifiers: {} }, cx);
  assert.equal(view.modal?.kind, "list");
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.equal(view.modal, null);
  assert.deepEqual(calls.closed, [], "the review itself stays");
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

test("dispatch: page movement sizes by the measured panel", async () => {
  const view = await openedView();
  assert.equal(view.pageRows(), 20, "before the first measurement: twenty rows stand in");
  view.size = { height: 24 + 28 * 21 };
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

// ----- the pane surface: nothing closes, the draft persists -----

const DRAFT_SOURCE = { tab: "t1", space: "s1", agent: "a1", machine: null, root: "/repo" };

test("dispatch: the pane command from keys.json flips tree and diff", async () => {
  const view = await openedView();
  assert.equal(view.s.pane, "tree");
  vpHeight = 40;
  view.command("pane");
  assert.equal(view.s.pane, "diff");
  assert.ok(calls.scrolled.length > 0, "the cursor of the new pane is revealed");
  view.command("revue.pane");
  assert.equal(view.s.pane, "tree", "the whole action string is answered too");
});

test("dispatch: the footer pane key follows the live keymap", async () => {
  keysImpl = () => [{ section: "mod:revue", keys: "tab", action: "revue.pane" }];
  assert.equal(sandbox.__paneKey(), "Tab");
  keysImpl = null;
  assert.equal(sandbox.__paneKey(), "ctrl-p");
});

test("dispatch: a multi-agent space prefers the remembered tab", async () => {
  agentsImpl = () => [
    { address: "a1", tab: "t1", space: "s1", space_name: "revue", tab_name: "1", tab_index: 1 },
    { address: "a2", tab: "t2", space: "s1", space_name: "revue", tab_name: "2", tab_index: 2 },
  ];
  const view = await openedView({ source: { tab: "t2", space: "s1", agent: "a2", machine: null, root: "/repo" } });
  assert.equal(view.s.source.tab, "t2");
  agentsImpl = null;
});

test("dispatch: a multi-agent space with nothing remembered offers the picker", async () => {
  agentsImpl = () => [
    { address: "a1", tab: "t1", space: "s1", space_name: "revue", tab_name: "1", tab_index: 1 },
    { address: "a2", tab: "t2", space: "s1", space_name: "revue", tab_name: "2", tab_index: 2 },
  ];
  const view = await openedView();
  assert.equal(view.modal?.kind, "agents");
  agentsImpl = null;
});

test("pane: the editor's submit mirrors the note into the shared draft", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  view.s.diffCursor = view.s.lineRows().find(({ r }) => r.type === "+").i;
  view.key({ keystroke: "a", modifiers: {} }, cx);
  view.editState.set_value("keep me");
  view.editState.handlers.submit({}, cx);
  const draft = sharedStore["revue.draft"];
  assert.equal(draft.source.tab, "t1");
  assert.deepEqual(draft.state.annotations.map((a) => a.text), ["keep me"]);
});

test("pane: with no agent in sight the draft answers with its source and notes", async () => {
  const view = await openedView({
    focus: () => ({ tab: "t9", space: "s9", cwd: "/repo" }),
    draft: {
      source: DRAFT_SOURCE,
      state: { annotations: [{ file: "a.js", line: 2, endLine: null, type: "+", text: "kept" }], reviewed: ["b.js"] },
    },
  });
  assert.equal(view.s.error, null, "a live draft is not an error");
  assert.equal(view.s.source.tab, "t1");
  assert.equal(view.s.annotations.size, 1);
  assert.ok(view.s.reviewed.has("b.js"));
  assert.ok(view.s.diffRows.some((r) => r.kind === "comment" && r.text === "kept"), "the note reads inline on its file at once");
});

test("pane: no source offers the agent picker, Esc falls back to the error panel", async () => {
  const view = await openedView({
    focus: () => ({ tab: "t9", space: "s9", cwd: "/repo" }),
  });
  assert.equal(view.modal?.kind, "agents");
  assert.ok(view.modal.choices.length >= 1);
  assert.equal(view.s.loading, false);
  view.render(cx);
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.match(view.s.error, /No agent/);
  assert.deepEqual(calls.closed, [], "the pane stays; the host closes it");
});

test("dispatch: the picker's Enter binds the chosen agent and opens it", async () => {
  const view = await openedView({ focus: () => ({ tab: "t9", space: "s9", cwd: "/repo" }) });
  assert.equal(view.modal?.kind, "agents");
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(view.modal, null);
  assert.equal(view.s.source.tab, "t1");
  assert.equal(view.s.selected, "a.js");
  assert.equal(sharedStore["revue.source"].tab, "t1", "the binding is remembered");
  assert.equal(view.s.source.root, "/repo", "the picker binds the agent's cwd, not the space folder");
});

test("dispatch: a tab-born copy binds its own space's agent, not a remembered other", async () => {
  const view = await openedView({
    source: { tab: "other", space: "sX", agent: "aX", machine: null, root: "/other" },
    focus: () => ({ tab: "t9", space: "s1", cwd: null }),
  });
  assert.equal(view.modal, null, "the caller space has an agent: no picker, no stale binding");
  assert.equal(view.s.source.tab, "t1");
  assert.equal(view.s.source.space, "s1");
  assert.equal(view.s.selected, "a.js");
});

test("dispatch: reopen binds from the remembered source after the draft is cleared", async () => {
  await openedView();
  const remembered = sharedStore["revue.source"];
  assert.equal(remembered.tab, "t1");
  const second = await openedView({ source: remembered, focus: () => ({ tab: "t9", space: "s9", cwd: "/repo" }) });
  assert.equal(second.s.error, null);
  assert.equal(second.modal, null, "no picker needed: the source is remembered");
  assert.equal(second.s.source.tab, "t1");
});

test("dispatch: close clears the draft but keeps the remembered source", async () => {
  const view = await openedView();
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "note");
  await view.close();
  assert.equal(sharedStore["revue.draft"], null);
  assert.equal(sharedStore["revue.source"].tab, "t1");
});

test("dispatch: reopening on the same tab restores the draft", async () => {
  const view = await openedView({
    draft: { source: DRAFT_SOURCE, state: { annotations: [{ file: "a.js", line: 2, endLine: null, type: "+", text: "survived" }], reviewed: [] } },
  });
  assert.equal(view.s.annotations.size, 1);
  assert.ok(view.s.diffRows.some((r) => r.text === "survived"));
});

test("dispatch: deleting the last note empties the draft, not a ghost", async () => {
  const view = await openedView();
  view.s.pane = "diff";
  view.s.diffCursor = view.s.lineRows().find(({ r }) => r.type === "+").i;
  view.s.annotate({ file: "a.js", line: 2, type: "+" }, "only");
  view.s.syncDraft();
  assert.equal(sharedStore["revue.draft"].state.annotations.length, 1);
  view.key({ keystroke: "d", modifiers: {} }, cx);
  assert.equal(view.s.annotations.size, 0);
  assert.deepEqual(sharedStore["revue.draft"].state.annotations, []);
});

test("dispatch: an open records the source, so a first pane copy can bind", async () => {
  await openedView();
  const draft = sharedStore["revue.draft"];
  assert.equal(draft.source.tab, "t1");
  assert.deepEqual(draft.state.annotations, [], "the binding is stored even before any note");
});

test("dispatch: a git that cannot run is named, not called 'not a repository'", async () => {
  execImpl = () => { throw new Error("spawn git ENOENT"); };
  const view = await openedView();
  assert.ok(view.s.error, "the failure is reported, not stranded on Loading");
  assert.match(view.s.error, /git/i);
  assert.ok(!view.s.error.includes("Not a git repository"), "a missing git is not a missing repository");
  assert.match(view.s.error, /not installed or not on PATH/, "ENOENT reads in plain words");
  assert.equal(view.s.loading, false);
  execImpl = null;
});

test("dispatch: an unreadable resolved source still falls back to a live remembered one", async () => {
  const remembered = { tab: "t2", space: "s1", agent: "a2", machine: null, root: "/other" };
  agentsImpl = () => [
    { address: "a1", tab: "t1", space: "s1", space_name: "revue", tab_name: "1", tab_index: 1 },
    { address: "a2", tab: "t2", space: "s1", space_name: "revue", tab_name: "2", tab_index: 2 },
  ];
  // Every git read fails except the remembered source's repository: the
  // resolved space is unreachable, the remembered one is alive.
  execImpl = (cmd, args, options) => {
    if (options?.cwd !== "/other") throw new Error("machine unreachable");
    const a = args ?? [];
    if (a.includes("--show-current")) return { code: 0, stdout: "main\n", stderr: "" };
    if (a.includes("--show-toplevel")) return { code: 0, stdout: options.cwd + "\n", stderr: "" };
    if (a.includes("ls-files")) return { code: 0, stdout: "", stderr: "" };
    return { code: 0, stdout: SAMPLE, stderr: "" };
  };
  try {
    const view = await openedView({ source: remembered });
    assert.equal(view.s.error, null, "the resolved failure does not strand the copy");
    assert.equal(view.s.source.tab, "t2", "the live remembered source binds");
    assert.equal(view.s.source.root, "/other");
    assert.equal(view.s.loading, false);
  } finally {
    execImpl = null;
    agentsImpl = null;
  }
});

test("dispatch: a failed bind names the failure on the error panel", async () => {
  const view = await openedView({ focus: () => ({ tab: "t9", space: "s9", cwd: "/repo" }) });
  assert.equal(view.modal?.kind, "agents");
  execImpl = () => { throw new Error("machine unreachable"); };
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(view.modal, null);
  assert.match(view.s.error, /git/i);
  execImpl = null;
});

test("dispatch: a rejecting command channel does not crash the copy", async () => {
  nextCommandImpl = () => Promise.reject(new Error("channel closed"));
  const view = await openedView();
  await new Promise((r) => setImmediate(r));
  assert.ok(view.s, "the copy lives; the loop left quietly");
  nextCommandImpl = null;
});

// ----- the icon-pack follower: per-copy cache, callback delivery -----

function followerCx() {
  const fakeCx = {
    spawn: (fn) => Promise.resolve(fn(fakeCx)),
    timer: { after: (_ms, fn) => { fn(); } },
    notify: () => {},
  };
  return fakeCx;
}

test("file-icons: the follower delivers through the callback, a reread gives a new identity", async () => {
  const table = { file: "f", folder: "d", fileNames: {}, folderNames: {}, fileExtensions: {} };
  readTextImpl = async () => JSON.stringify(table);
  let watchCalls = 0;
  watchImpl = () => {
    watchCalls++;
    if (watchCalls === 1) return Promise.resolve([]);
    return new Promise(() => {});
  };
  const delivered = [];
  sandbox.followFileIcons(followerCx(), (icons) => delivered.push(icons));
  await new Promise((r) => setImmediate(r));
  assert.equal(delivered.length, 2, "the first read plus the watch event's reread");
  assert.notStrictEqual(delivered[0], delivered[1], "a reread gives a new object: identity tells the view to redraw");
  assert.equal(delivered[1].file, "f");
  assert.equal(watchCalls, 2, "the second watch waits");
  readTextImpl = null;
  watchImpl = null;
});

test("file-icons: an absent pack delivers nothing", async () => {
  readTextImpl = async () => null;
  watchImpl = () => new Promise(() => {});
  const delivered = [];
  sandbox.followFileIcons(followerCx(), (icons) => delivered.push(icons));
  await new Promise((r) => setImmediate(r));
  assert.equal(delivered.length, 0, "no table, nothing to draw");
  readTextImpl = null;
  watchImpl = null;
});

test("dispatch: retry without a source re-runs the whole open", async () => {
  const view = await openedView({ focus: () => ({ tab: "t9", space: "s9", cwd: "/repo" }) });
  assert.equal(view.modal?.kind, "agents", "nothing remembered: the picker offers a source");
  view.key({ keystroke: "escape", modifiers: {} }, cx);
  assert.match(view.s.error, /No agent/);
  focusedImpl = null; // the agent tab is in sight again
  view.key({ keystroke: "enter", modifiers: {} }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(view.s.error, null, "Retry resolves the source, not just the snapshot");
  assert.equal(view.s.source.tab, "t1");
  assert.equal(view.s.selected, "a.js");
});
