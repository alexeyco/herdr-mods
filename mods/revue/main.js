// main.js: the View — glue only. It owns focus, scrolls, modal input states
// and the pane lifecycle; the core session owns state and operations, the
// adapter owns Herdr, ui/render owns elements.
import { View, div } from "gpui-kit";
import { v_flex, InputState, Input, VirtualListScrollHandle, ScrollHandle } from "gpui-base";
import { theme, checking, nextCommand } from "herdr";
import { ReviewSession } from "./core/session.js";
import { DEFAULT_SETTINGS } from "./core/settings.js";
import { resolveBinding } from "./core/keys.js";
import { wrappedLines } from "./core/diff.js";
import { wrapChars } from "./core/layout.js";
import { createGateway, loadSettings, resolveSource, loadDraft, saveDraft, clearDraft, paneKey, loadSource, saveSource, agentChoices, sourceForChoice, renameOwnPane } from "./adapters/herdr.js";
import { followFileIcons } from "./adapters/file-icons.js";
import * as ui from "./ui/render.js";
import { RADIUS, codeSize, rowHeight } from "./ui/kit.js";

export default class Revue extends View {
  init(given, cx) {
    this.g = createGateway();
    this.s = new ReviewSession(this.g);
    this.modal = null;
    this.editing = null;
    this.editState = InputState.new({ placeholder: "Comment…" });
    this.editState.on("submit", (_e, cx) => {
      if (this.editing) this.s.annotate(this.editing.target, this.editState.value().trim());
      this.cancelEdit();
      this.revealDiffCursor();
      this.syncDraft();
      cx.notify();
    });
    this.size = null;
    this.diffW = null;
    this.heightsCache = null;
    this.handle = cx.focus_handle();
    this.treeScroll = VirtualListScrollHandle.new();
    this.diffScroll = VirtualListScrollHandle.new();
    this.editScroll = ScrollHandle.new();
    this.listScroll = VirtualListScrollHandle.new();
    this.agentsScroll = VirtualListScrollHandle.new();
    if (checking()) {
      this.s.loading = false;
      return;
    }
    cx.spawn(async (cx) => {
      await this.start(cx);
      cx.notify();
    });
    // "focus" arrives when pane.go moves onto this copy (focusable: true),
    // and again when a popup over it closes: take the keyboard back.
    // "pane" arrives from the keys.json `mod:revue` section: Tab flips
    // tree and diff there, because the window's own traversal eats the key.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        this.command(c);
        cx.notify();
      }
    });
    followFileIcons(this, cx);
  }

  command(command) {
    if (command === "focus") {
      // Only take the keyboard when it is elsewhere: focusing an already
      // focused handle could feed Herdr another "focus" and spin the loop.
      if (!this.handle.is_focused()) this.handle.focus();
    } else if (command === "pane" || command === "revue.pane") {
      // The keys.json `mod:revue` section delivers the bare command or the
      // whole action string; both flip panes.
      this.s.togglePane();
      this.revealPane();
    }
  }

  async start(cx) {
    const { settings, problems } = await loadSettings("revue", DEFAULT_SETTINGS);
    if (problems.length) this.g.warn(problems.join("; "), "Revue settings");
    this.initialFilter = settings.filter;
    const draft = loadDraft();
    const remembered = loadSource();
    const { source, error } = await resolveSource();
    // A tab-born copy sees its own tab in focus, which has no agent: fall
    // back to the draft's source, then to the last bound source (kept apart
    // from the draft so closing a pass never forgets the tab).
    let chosen = null;
    if (!error) chosen = source;
    else if (draft?.source && this.g.agentAlive(draft.source)) chosen = draft.source;
    else if (remembered && this.g.agentAlive(remembered)) chosen = remembered;
    if (chosen) {
      if (draft?.source?.tab === chosen.tab) this.s.restore(draft.state);
      await this.s.open(chosen, settings.filter);
      this.warnSnapshot();
      saveSource(chosen);
      renameOwnPane(chosen.root);
      this.syncDraft();
    } else {
      // Nothing to bind: offer the agents rather than a Retry that cannot
      // resolve a source from inside the review's own tab.
      this.s.loading = false;
      this.modal = { kind: "agents", cursor: 0, choices: agentChoices() };
    }
    // Focus after the first layout: a handle no element tracks yet ignores
    // focus(), and the review would never hear a key (q, Tab, all of them).
    cx.timer.after(0, (cx) => {
      this.handle.focus();
      cx.notify();
    });
  }

  // Bind a picked agent and open its repository; remember the binding so
  // the next open resolves without focus on the calling tab.
  async bindSource(choice, cx) {
    const { source, error } = await sourceForChoice(choice);
    if (error) {
      this.g.error(error);
      return;
    }
    this.modal = null;
    saveSource(source);
    renameOwnPane(source.root);
    const draft = loadDraft();
    if (draft?.source?.tab === source.tab) this.s.restore(draft.state);
    await this.s.open(source, this.initialFilter ?? DEFAULT_SETTINGS.filter);
    this.warnSnapshot();
    this.syncDraft();
    this.handle.focus();
    cx.notify();
  }

  // A snapshot read can fail (git missing, a remote machine unreachable) or
  // leave files behind: say so instead of stranding the person on Loading.
  warnSnapshot() {
    const s = this.s;
    if (s.lostFiles.length) {
      this.g.warn(`Annotations on ${s.lostFiles.length} file(s) no longer in the diff: ${s.lostFiles.join(", ")}. They are kept, but their lines can no longer be quoted.`);
    }
    if (s.unreadable.size) {
      this.g.warn(`${s.unreadable.size} file(s) could not be read — missing, or over Herdr's 1 MiB read limit.`);
    }
  }

  // ----- keyboard -----

  key(e, cx) {
    if (this.modal) return this.modalKey(e, cx);
    if (this.s.error) {
      // The error panel owns the keyboard as the popups do: with unsent
      // annotations on screen no key reaches Herdr. Enter retries, q leaves
      // (asking first), and the mode keys answer too — an oversized diff is
      // narrowed by switching, not only by closing.
      cx.stop_propagation();
      const action = resolveBinding(e);
      if (e.keystroke === "enter") this.retry(cx);
      else if (["filter_unstaged", "filter_staged", "filter_all", "toggle_untracked"].includes(action)) this.act(action, cx);
      cx.notify();
      return;
    }
    // While the inline editor is open the keyboard belongs to its input:
    // the review keymap must not steal printable keys from the comment.
    if (this.editing) {
      if (e.keystroke === "escape") {
        cx.stop_propagation();
        this.cancelEdit();
        cx.notify();
      }
      return;
    }
    if (e.keystroke === "escape") {
      // Top-level Esc stays inert: it belongs to Herdr, and a stray press
      // must never cost the review its surface. Leaving is not a key's job
      // at all — the tab closes through the host.
      // The mod's own popups do close with Esc (modalKey), safely stopped.
      cx.stop_propagation();
      return;
    }
    if (e.keystroke === "enter") {
      cx.stop_propagation();
      if (this.s.pane === "tree") {
        const node = this.s.rows[this.s.treeCursor]?.node;
        if (node?.dir) this.s.toggleFolder(node.path);
        else if (node) cx.spawn(async (cx) => { await this.s.select(node.path); cx.notify(); });
      } else {
        this.act("annotate_line", cx);
      }
      cx.notify();
      return;
    }
    const action = resolveBinding(e);
    if (!action) return;
    cx.stop_propagation();
    this.act(action, cx);
    cx.notify();
  }

  modalKey(e, cx) {
    const m = this.modal;
    // While the mod's own popup is open, no key escapes to Herdr — not even
    // the unhandled ones: a `q` over a popup must never reach the host and
    // drop the annotations. Esc closes the popup; Enter commits or closes.
    cx.stop_propagation();
    if (e.keystroke === "escape") {
      if (m.kind === "agents") {
        // Dismissing the choice leaves no source: fall back to the error
        // panel, whose Retry re-resolves once an agent tab is in sight.
        this.modal = null;
        this.s.fail("No agent in this tab — review comments would have nowhere to go.");
      } else {
        this.closeModal();
      }
    } else if (m.kind === "agents") {
      const choices = m.choices ?? [];
      if (e.keystroke === "down") m.cursor = Math.min(choices.length - 1, m.cursor + 1);
      else if (e.keystroke === "up") m.cursor = Math.max(0, m.cursor - 1);
      else if (e.keystroke === "enter" && choices[m.cursor]) {
        const choice = choices[m.cursor];
        cx.spawn(async (cx) => { await this.bindSource(choice, cx); });
      }
      this.agentsScroll.scroll_to_item(m.cursor);
    } else if (m.kind === "list") {
      const entries = this.s.annotations.list();
      if (e.keystroke === "down") m.cursor = Math.min(entries.length - 1, m.cursor + 1);
      else if (e.keystroke === "up") m.cursor = Math.max(0, m.cursor - 1);
      else if (e.keystroke === "enter" && entries[m.cursor]) {
        this.modal = null;
        cx.spawn(async (cx) => {
          this.reveal(await this.s.jumpToAnnotation(entries[m.cursor]));
          this.handle.focus();
          cx.notify();
        });
      }
      this.listScroll.scroll_to_item(m.cursor);
    } else if (e.keystroke === "enter") {
      if (m.kind === "info") this.closeModal();
      else if (m.kind === "confirm") this.confirmYes(cx);
    }
    cx.notify();
  }

  closeModal() {
    this.modal = null;
    this.handle.focus();
  }

  // Leaving with annotations always asks first — including from the error
  // panel, where a retry failed but the comments are still worth keeping.
  confirmYes(cx) {
    const m = this.modal;
    this.modal = null;
    if (m.action === "reload") this.reload(cx);
    cx.notify();
  }

  // ----- actions -----

  act(action, cx) {
    const s = this.s;
    const async = (fn) => cx.spawn(async (cx) => { await fn(); cx.notify(); });
    switch (action) {
      case "down": async(() => this.moveReveal(1)); break;
      case "up": async(() => this.moveReveal(-1)); break;
      case "page_down": { const p = this.pageRows(); async(() => this.moveReveal(p)); break; }
      case "page_up": { const p = this.pageRows(); async(() => this.moveReveal(-p)); break; }
      case "home": async(() => this.moveReveal(-Infinity)); break;
      case "end": async(() => this.moveReveal(Infinity)); break;
      case "scroll_left": s.scrollHorizontal(-8); break;
      case "scroll_right": s.scrollHorizontal(8); break;
      case "next_hunk": this.reveal({ pane: "diff", index: s.stepHunk(1) }); break;
      case "prev_hunk": this.reveal({ pane: "diff", index: s.stepHunk(-1) }); break;
      case "toggle_pane": s.togglePane(); this.revealPane(); break;
      case "annotate_line": {
        const r = s.cursorLine();
        if (r && s.selected) this.openInput({ file: s.selected, line: s.annotationLine(r), type: r.type }, cx);
        break;
      }
      case "annotate_file":
        if (s.selected) this.openInput({ file: s.selected, line: 0, type: "file" }, cx);
        break;
      case "annotation_list":
        if (s.annotations.size) this.modal = { kind: "list", cursor: 0 };
        break;
      case "next_annotation": async(async () => this.reveal({ pane: "diff", index: await s.stepAnnotation(1) })); break;
      case "prev_annotation": async(async () => this.reveal({ pane: "diff", index: await s.stepAnnotation(-1) })); break;
      case "delete_annotation":
        s.deleteAtCursor();
        this.syncDraft();
        break;
      case "toggle_collapsed": s.toggleView("collapsed"); break;
      case "toggle_compact": s.toggleView("compact"); break;
      case "toggle_wrap": s.toggleView("wrap"); break;
      case "toggle_tree": s.toggleView("tree"); break;
      case "toggle_line_numbers": s.toggleView("lineNumbers"); break;
      case "toggle_hunk": s.toggleView("hunk"); break;
      case "mark_reviewed":
        s.markReviewed();
        this.syncDraft();
        // In the diff, Space means "reviewed, next": advance when there is
        // one, and bring the new file's top row on screen.
        if (s.pane === "diff") async(async () => this.reveal(await s.stepFile(1)));
        break;
      case "filter_annotated": s.toggleAnnotatedOnly(); break;
      case "toggle_untracked":
        if (s.toggleUntracked()) this.reload(cx);
        break;
      case "info": this.modal = { kind: "info" }; break;
      case "filter_unstaged": case "filter_staged": case "filter_all": {
        if (s.setFilter(action.slice(7))) this.reload(cx);
        break;
      }
      case "filter_reviewed": s.toggleHideReviewed(); break;
      case "reload":
        if (s.annotations.size) this.modal = { kind: "confirm", text: `Reload the diff? ${s.annotations.size} comment(s) will be kept.`, action: "reload" };
        else this.reload(cx);
        break;
    }
  }

  // ----- draft -----

  // Mirror the unsent review into Herdr's shared store so any copy restores
  // it later, and a pane copy born away from its source can bind to the tab
  // remembered there. An empty review keeps the source alone: deleting the
  // last note must not leave a ghost to resurrect.
  syncDraft() {
    if (!this.s.source) return;
    const draft = { source: this.s.source, state: this.s.serialize() };
    // setShared re-renders every mod: write only when the picture changed.
    const cur = loadDraft();
    if (cur && JSON.stringify(cur) === JSON.stringify(draft)) return;
    saveDraft(draft);
  }

  // Bring the position a session operation returned on screen: a highlight
  // off-screen reads as "the key did nothing".
  reveal(pos) {
    if (pos?.pane === "tree") this.treeScroll.scroll_to_item(pos.index, "center");
    else if (pos?.pane === "diff") this.diffScroll.scroll_to_item(pos.index, "center");
  }

  // One page of movement: the rows that fit the measured panel. Until the
  // first measurement lands, twenty rows stand in.
  pageRows() {
    const h = this.size?.height;
    if (!h) return 20;
    return Math.max(4, Math.floor(Math.max(0, h - 24) / rowHeight()));
  }

  // Bring the cursor of the pane we just switched to on screen.
  revealPane() {
    if (this.s.pane === "tree") this.treeScroll.scroll_to_item(this.s.treeCursor, "center");
    else this.revealDiffCursor();
  }

  // Minimal diff scroll: only move when the cursor leaves the visible area,
  // keeping one spare row below when scrolling down. Recentering on every
  // keystroke is what made the view jerk; a visible cursor stays put.
  revealDiffCursor() {
    const s = this.s;
    const chars = wrapChars(Math.max(200, this.diffW ?? 900), codeSize(), s.view.lineNumbers);
    const heights = this.diffHeights(s, chars);
    const hAt = (i) => (Array.isArray(heights) ? heights[i] : heights);
    let top = 0;
    for (let i = 0; i < s.diffCursor; i++) top += hAt(i);
    const bottom = top + hAt(s.diffCursor);
    const off = this.diffScroll.offset().y;
    const vp = this.diffScroll.viewport_size().height;
    if (top < off || bottom > off + vp - rowHeight()) this.diffScroll.scroll_to_item(s.diffCursor, "top");
  }

  async moveReveal(delta) {
    const pos = await this.s.move(delta);
    if (pos?.pane === "tree") this.reveal(pos);
    else this.revealDiffCursor();
  }

  // Retry: re-read the snapshot when a source is bound; before that the
  // whole open runs again — a pane copy born away from its source may find
  // the draft or the agent tab by now.
  retry(cx) {
    if (this.s.source) this.reload(cx);
    else cx.spawn(async (cx) => { await this.start(cx); cx.notify(); });
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      await this.s.reload();
      this.warnSnapshot();
      cx.notify();
    });
  }

  // Closing the tab ends the pass: deliver what is unsent, then let the
  // draft go. The host gives close() a short deadline in which a newly
  // started exec can finish; a send that misses it — or a dead agent —
  // leaves the draft intact, so the next open restores the notes and the
  // next close retries. A pass with nothing to send simply clears.
  async close() {
    const s = this.s;
    if (!s.source) return;
    if (!s.annotations.size) {
      clearDraft();
      return;
    }
    if (!this.g.agentAlive(s.source)) return; // the draft keeps the notes for the next open
    // Clear before the await: the host can tear the copy down mid-send, and
    // a clear that lands after teardown never persists — the notes would
    // resurrect and re-send on every open. On failure, put them back.
    const draft = { source: s.source, state: s.serialize() };
    clearDraft();
    try {
      await this.g.send(s.source, s.message());
    } catch {
      saveDraft(draft);
    }
  }

  // ----- modals -----

  // The comment editor is a docked inline row in the diff column, not a
  // popup over the review: no scrim, no popup-in-popup.
  openInput(target, cx) {
    this.editState.set_value(this.s.annotations.get(target.file, target.line, target.type)?.text ?? "");
    this.editing = { target };
    cx.timer.after(0, (cx) => {
      this.editState.focus();
      // Reveal the editor slot with the smallest scroll needed: a visible
      // slot stays put (no jitter), a slot below the fold (last line of a
      // long file) is brought into view.
      const s = this.s;
      const chars = wrapChars(Math.max(200, this.diffW ?? 900), codeSize(), s.view.lineNumbers);
      const off = this.diffScroll.offset().y;
      const vp = this.diffScroll.viewport_size().height;
      const { from, at } = s.editWindowRange(target, off, vp, this.diffHeights(s, chars), rowHeight());
      const editorIndex = (at === -1 || at < from) ? 0 : at - from + 1;
      this.editScroll.scroll_to_item(editorIndex);
      cx.notify();
    });
  }

  cancelEdit() {
    this.editing = null;
    this.editState.set_value("");
    this.handle.focus();
  }

  // Key handlers live on a wrapper: on_key_down is wired on div/h_flex/v_flex
  // and the semantic controls, not on Input (gpui-kit.d.ts says so), so a
  // handler written on the Input itself would never fire.
  // Fresh element each render (GPUI elements are single-use); the keyboard
  // lives in the InputState, and the id keeps the element's identity stable.
  buildEditEl() {
    const t = theme();
    return div().id("revue-edit-wrap").flex_1().min_w(0)
      .on_key_down((e, cx) => {
        if (e.keystroke !== "escape") return;
        cx.stop_propagation();
        this.cancelEdit();
        cx.notify();
      })
      .child(Input.new(this.editState)
        .id("revue-edit-input")
        .h(26).flex_1().min_w(0).px(8).bg(t.background).border(1).border_color(t.input).rounded(RADIUS));
  }

  // The callbacks the UI draws with: every mouse route into the session.
  // A click that leaves the commented file closes the editor: it belongs to
  // that line, and keeping it open would strand the keyboard on an invisible
  // input (the review keys answer the editor's file only).
  hooks() {
    const s = this.s;
    return {
      treeScroll: this.treeScroll,
      diffScroll: this.diffScroll,
      diffHeights: (sess, chars) => this.diffHeights(sess, chars),
      onDiffSize: (size, cx) => {
        this.diffW = size.width;
        cx.notify();
      },
      onRetry: (cx) => this.retry(cx),
      onFilter: (value, cx) => {
        if (this.editing) this.cancelEdit();
        this.handle.focus();
        if (s.setFilter(value)) this.reload(cx);
      },
      onUntracked: (_e, cx) => {
        if (this.editing) this.cancelEdit();
        this.handle.focus();
        this.act("toggle_untracked", cx);
      },
      onUnreviewed: (_e, cx) => { this.handle.focus(); this.act("filter_reviewed", cx); },
      onWrap: (_e, cx) => { this.handle.focus(); this.act("toggle_wrap", cx); },
      onAction: (action, cx) => { this.handle.focus(); this.act(action, cx); },
      onTreeClick: (key, cx) => {
        if (!this.editing) this.handle.focus();
        const path = s.clickTree(key);
        if (path && this.editing && path !== this.editing.target.file) this.cancelEdit();
        if (path) cx.spawn(async (cx) => { await s.select(path); cx.notify(); });
        cx.notify();
      },
      onDiffClick: (key, cx) => {
        if (!this.editing) this.handle.focus();
        s.clickDiff(key);
        cx.notify();
      },
    };
  }

  // ----- render -----

  // Row heights for the diff's virtual list. Without wrap every row is the
  // same height: one number crosses the boundary, not one per row. Wrapped
  // heights are cached until the rows, the column width or the code size
  // change — a render must not recompute them all.
  diffHeights(s, chars) {
    if (!s.view.wrap) return rowHeight();
    const cs = codeSize();
    const c = this.heightsCache;
    if (c && c.rows === s.diffRows && c.chars === chars && c.cs === cs) return c.sizes;
    const sizes = s.diffRows.map((r) => r.kind === "line" ? wrappedLines(r.text, chars) * rowHeight() : rowHeight());
    this.heightsCache = { rows: s.diffRows, chars, cs, sizes };
    return sizes;
  }

  render(cx) {
    const t = theme();
    const s = this.s;
    // The review is a pane: it fills the surface, Herdr draws the chrome.
    // Every press is stopped so a stray drag never rearranges the layout
    // under the cursor mid-click.
    const root = v_flex()
      .id("revue-root")
      .relative()
      .size_full()
      .bg(t.surface)
      .overflow_hidden()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .text_color(t.foreground)
      .text_size(13)
      .on_size_change((size, cx) => {
        this.size = size;
        cx.notify();
      })
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx));
    if (s.loading) {
      return root.child(div().flex_1().flex().items_center().justify_center().text_color(t.muted).child("Loading…"));
    }
    // The callbacks the UI draws with: every mouse route into the session.
    // One named seam, the same shape ui/render.js expects.
    const hooks = this.hooks();
    if (s.error) {
      return root.child(ui.errorPanel(s, t, hooks));
    }
    // Virtual lists need definite pixel heights: measure the root, hand the
    // panels exact heights (the pane header is Herdr's; only the 24px footer
    // is ours).
    const h = Math.max(0, (this.size?.height ?? 0) - 24);
    const m = this.modal;
    return root
      .child(ui.body(s, t, h, hooks, this.fileIcons, this.editing, this.buildEditEl(), this.diffW, this.editScroll))
      .child(ui.statusBar(s, t, hooks, this.editing, paneKey()))
      .when(m, (el) => el.child(ui.modal(m, s, t, {
        yes: (cx) => this.confirmYes(cx),
        no: (cx) => {
          this.modal = null;
          this.handle.focus();
          cx.notify();
        },
        jump: (i, cx) => {
          const a = s.annotations.list()[i];
          if (!a) return;
          this.modal = null;
          cx.spawn(async (cx) => {
            this.reveal(await s.jumpToAnnotation(a));
            this.handle.focus();
            cx.notify();
          });
        },
        choose: (i, cx) => {
          const c = this.modal?.choices?.[i];
          if (!c) return;
          cx.spawn(async (cx) => { await this.bindSource(c, cx); });
        },
      }, { list: this.listScroll, agents: this.agentsScroll })));
  }
}
