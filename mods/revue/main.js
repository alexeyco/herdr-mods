// main.js: the View — glue only. It owns focus, scrolls, modal input states
// and the overlay lifecycle; the core session owns state and operations, the
// adapter owns Herdr, ui/render owns elements.
import { View, div } from "gpui-kit";
import { v_flex, InputState, Input, VirtualListScrollHandle, ScrollHandle } from "gpui-base";
import { props, theme, checking, nextCommand } from "herdr";
import { ReviewSession } from "./core/session.js";
import { DEFAULT_SETTINGS } from "./core/settings.js";
import { resolveBinding } from "./core/keys.js";
import { createGateway, loadSettings, resolveSource } from "./adapters/herdr.js";
import { followFileIcons } from "./adapters/file-icons.js";
import * as ui from "./ui/render.js";
import { RADIUS } from "./ui/kit.js";

export default class Revue extends View {
  init(given, cx) {
    this.p = props() ?? given ?? {};
    this.g = createGateway();
    this.s = new ReviewSession(this.g);
    this.modal = null;
    this.editing = null;
    this.editState = InputState.new({ placeholder: "Comment…" });
    this.editState.on("submit", (_e, cx) => {
      if (this.editing) {
        this.s.annotate(this.editing.target, this.editState.value().trim());
        this.s.buildDiffRows();
      }
      this.cancelEdit();
      cx.notify();
    });
    this.size = null;
    this.handle = cx.focus_handle();
    this.treeScroll = VirtualListScrollHandle.new();
    this.diffScroll = VirtualListScrollHandle.new();
    this.editScroll = ScrollHandle.new();
    if (checking()) {
      this.s.loading = false;
      return;
    }
    cx.spawn(async (cx) => {
      await this.start(cx);
      cx.notify();
    });
    // Tab is bound in keys.json mod:revue: the window's focus traversal would
    // otherwise eat it before our handler; the command path flips the pane.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "pane") {
          this.s.pane = this.s.pane === "tree" ? "diff" : "tree";
          this.revealPane();
        }
        cx.notify();
      }
    });
    followFileIcons(this, cx);
  }

  async start(cx) {
    const { settings, problems } = await loadSettings("revue", DEFAULT_SETTINGS);
    if (problems.length) this.g.warn(problems.join("; "));
    const { source, error } = await resolveSource();
    if (error) {
      this.g.error(error);
      this.g.close(this.p.overlay);
      return;
    }
    await this.s.open(source, settings.filter);
    this.handle.focus();
  }

  // ----- keyboard -----

  key(e, cx) {
    if (this.modal) return this.modalKey(e, cx);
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
      // Herdr would close the overlay natively and drop the annotations;
      // leaving is q or Q only, as in revdiff. Esc cancels an open edit.
      cx.stop_propagation();
      if (this.editing) {
        this.cancelEdit();
        cx.notify();
      }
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
    // Esc is inert everywhere in the review: stopped here so Herdr's native
    // dialog dismissal never sees it. Popups close with their buttons/Enter.
    if (e.keystroke === "escape") {
      cx.stop_propagation();
      return;
    }
    if (e.keystroke === "enter" && (m.kind === "info" || m.kind === "help")) {
      cx.stop_propagation();
      this.closeModal();
      cx.notify();
      return;
    }
    if (m.kind === "confirm") {
      if (e.keystroke === "enter") {
        cx.stop_propagation();
        this.confirmYes(cx);
      }
      return;
    }
    if (m.kind === "list") {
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
      } else return;
      cx.stop_propagation();
      cx.notify();
    }
  }

  closeModal() {
    this.modal.state?.release();
    this.modal = null;
    this.handle.focus();
  }

  confirmYes(cx) {
    const m = this.modal;
    this.modal = null;
    if (m.action === "reload") this.reload(cx);
    else {
      this.s.annotations.map.clear();
      this.g.close(this.p.overlay);
    }
    cx.notify();
  }

  // ----- actions -----

  act(action, cx) {
    const s = this.s;
    const reveal = (pos) => {
      if (pos?.pane === "tree") this.treeScroll.scroll_to_item(pos.index, "center");
      else if (pos?.pane === "diff") this.diffScroll.scroll_to_item(pos.index, "center");
    };
    const async = (fn) => cx.spawn(async (cx) => { await fn(); cx.notify(); });
    switch (action) {
      case "down": async(async () => reveal(await s.move(1))); break;
      case "up": async(async () => reveal(await s.move(-1))); break;
      case "page_down": async(async () => reveal(await s.move(20))); break;
      case "page_up": async(async () => reveal(await s.move(-20))); break;
      case "half_page_down": async(async () => reveal(await s.move(10))); break;
      case "half_page_up": async(async () => reveal(await s.move(-10))); break;
      case "home": async(async () => reveal(await s.move(-Infinity))); break;
      case "end": async(async () => reveal(await s.move(Infinity))); break;
      case "scroll_left": s.scrollHorizontal(-8); break;
      case "scroll_right": s.scrollHorizontal(8); break;
      case "next_item": async(() => s.stepFile(1)); break;
      case "prev_item": async(() => s.stepFile(-1)); break;
      case "file_picker": this.openPicker(cx); break;
      case "next_hunk": reveal({ pane: "diff", index: s.stepHunk(1) }); break;
      case "prev_hunk": reveal({ pane: "diff", index: s.stepHunk(-1) }); break;
      case "toggle_pane": s.pane = s.pane === "tree" ? "diff" : "tree"; this.revealPane(); break;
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
      case "next_annotation": async(async () => reveal({ pane: "diff", index: await s.stepAnnotation(1) })); break;
      case "prev_annotation": async(async () => reveal({ pane: "diff", index: await s.stepAnnotation(-1) })); break;
      case "delete_annotation": s.deleteAtCursor(); s.buildDiffRows(); break;
      case "toggle_collapsed": s.toggleView("collapsed"); break;
      case "toggle_compact": s.toggleView("compact"); break;
      case "toggle_wrap": s.toggleView("wrap"); break;
      case "toggle_tree": s.toggleView("tree"); break;
      case "toggle_line_numbers": s.toggleView("lineNumbers"); break;
      case "toggle_hunk": s.toggleView("hunk"); break;
      case "mark_reviewed":
        s.markReviewed();
        // In the diff, Space means "reviewed, next": advance when there is one.
        if (s.pane === "diff") async(() => s.stepFile(1));
        break;
      case "filter_annotated": s.annotatedOnly = !s.annotatedOnly; s.rebuildTree(); break;
      case "toggle_untracked":
        if (s.filter === "unstaged") {
          s.untracked = !s.untracked;
          this.reload(cx);
        }
        break;
      case "info": this.modal = { kind: "info" }; break;
      case "help": this.modal = { kind: "help" }; break;
      case "filter_unstaged": case "filter_staged": case "filter_all": {
        const value = action.slice(7);
        if (s.filter !== value) {
          s.filter = value;
          this.reload(cx);
        }
        break;
      }
      case "filter_reviewed": s.hideReviewed = !s.hideReviewed; s.rebuildTree(); break;
      case "reload":
        if (s.annotations.size) this.modal = { kind: "confirm", text: `Reload the diff? ${s.annotations.size} comment(s) will be kept.`, action: "reload" };
        else this.reload(cx);
        break;
      case "quit": async(() => this.quit()); break;
      case "discard_quit":
        this.modal = { kind: "confirm", text: s.annotations.size ? `Discard ${s.annotations.size} comment(s)?` : "Discard and close?", action: "discard" };
        break;
    }
  }

  // Bring the cursor of the pane we just moved to on screen: a highlight
  // off-screen reads as "the key did nothing".
  revealPane() {
    if (this.s.pane === "tree") this.treeScroll.scroll_to_item(this.s.treeCursor, "center");
    else this.diffScroll.scroll_to_item(this.s.diffCursor, "center");
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      await this.s.reload();
      cx.notify();
    });
  }

  async quit() {
    const s = this.s;
    if (!s.annotations.size) {
      this.g.close(this.p.overlay);
      return;
    }
    if (!this.g.agentAlive(s.source)) {
      this.g.error("The agent is no longer available — comments were not sent.");
      return;
    }
    try {
      await this.g.send(s.source, s.message());
      this.g.close(this.p.overlay);
    } catch (e) {
      this.g.error(`Could not send comments: ${e.message}`);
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
      this.editScroll.scroll_to_item(this.editWindowRow());
      cx.notify();
    });
  }

  // The editor row's index inside the plain window the diff shows while
  // editing: twenty rows of context above, the editor right under its line.
  editWindowRow() {
    if (this.editing?.target.line === 0) return 0;
    const at = this.s.diffRows.findIndex((r) => this.s.rowLine(r)
      && (this.s.rowLine(r).type === "-" ? this.s.rowLine(r).oldLine : this.s.rowLine(r).newLine) === this.editing?.target.line
      && this.editing?.target.file === this.s.selected);
    return Math.max(0, at) - Math.max(0, at - 20) + 1;
  }

  cancelEdit() {
    this.editing = null;
    this.editState.set_value("");
    this.handle.focus();
  }

  openPicker(cx) {
    const state = InputState.new({ placeholder: "Jump to file…" });
    state.on("submit", (_e, cx) => {
      const matches = this.s.pickerMatches(state.value());
      this.closeModal();
      if (matches.length) cx.spawn(async (cx) => { await this.s.select(matches[0]); cx.notify(); });
      cx.notify();
    });
    this.modal = { kind: "picker", state };
    cx.timer.after(0, (cx) => {
      state.focus();
      cx.notify();
    });
  }

  inputEl(m) {
    const t = theme();
    // Esc is stopped on the input itself, before Herdr's native dialog
    // dismissal can see it: in the picker it clears, then closes.
    return Input.new(m.state)
      .id("revue-picker-input")
      .h(28).px(8).bg(t.background).border(1).border_color(t.input).rounded(RADIUS)
      .on_key_down((e, cx) => {
        if (e.keystroke !== "escape") return;
        cx.stop_propagation();
        if (m.state.value()) m.state.set_value("");
        else this.closeModal();
        cx.notify();
      });
  }

  // Fresh element each render (GPUI elements are single-use); the keyboard
  // lives in the InputState, and the id keeps the element's identity stable.
  buildEditEl() {
    const t = theme();
    return Input.new(this.editState)
      .id("revue-edit-input")
      .h(26).flex_1().min_w(0).px(8).bg(t.background).border(1).border_color(t.input).rounded(RADIUS)
      .on_key_down((e, cx) => {
        if (e.keystroke !== "escape") return;
        cx.stop_propagation();
        this.cancelEdit();
        cx.notify();
      });
  }

  editEl() {
    return this.buildEditEl();
  }

  // ----- render -----

  render(cx) {
    const t = theme();
    const s = this.s;
    // A window-kind overlay: Esc belongs to the mod, never to Herdr's native
    // dismissal. We draw our own panel (frame: none) and stop every press so
    // the window is never dragged by accident.
    const root = v_flex()
      .id("revue-root")
      .relative()
      .size_full()
      .bg(t.surface)
      .rounded(10)
      .border(1)
      .border_color(t.border)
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
    const hooks = {
      treeScroll: this.treeScroll,
      diffScroll: this.diffScroll,
      onFilter: (value, cx) => {
        this.handle.focus();
        if (s.filter === value) return;
        s.filter = value;
        this.reload(cx);
      },
      onUntracked: (_e, cx) => { this.handle.focus(); this.act("toggle_untracked", cx); },
      onUnreviewed: (_e, cx) => { this.handle.focus(); this.act("filter_reviewed", cx); },
      onWrap: (_e, cx) => { this.handle.focus(); this.act("toggle_wrap", cx); },
      onAction: (action, cx) => { this.handle.focus(); this.act(action, cx); },
      onTreeClick: (key, cx) => {
        if (!this.editing) this.handle.focus();
        const i = s.rows.findIndex((r) => r.node.path === key);
        if (i === -1) return;
        s.treeCursor = i;
        s.pane = "tree";
        const node = s.rows[i].node;
        if (node.dir) s.toggleFolder(node.path);
        else cx.spawn(async (cx) => { await s.select(node.path); cx.notify(); });
        cx.notify();
      },
      onDiffClick: (key, cx) => {
        if (!this.editing) this.handle.focus();
        const i = Number(key.slice(1));
        const row = s.diffRows[i];
        if (row?.kind === "line") {
          s.diffCursor = i;
          s.pane = "diff";
          cx.notify();
        } else if (row?.kind === "folded") {
          s.diffCursor = i;
          s.toggleView("hunk");
          cx.notify();
        }
      },
    };
    // Virtual lists need definite pixel heights: measure the root, hand the
    // panels exact heights (header 36 + status 24).
    const h = Math.max(0, (this.size?.height ?? 0) - 60);
    return root
      .child(ui.header(s, t))
      .child(ui.body(s, t, h, hooks, this.fileIcons, this.editing, this.editEl(), this.size, this.editScroll))
      .child(ui.statusBar(s, t, hooks, this.editing))
      .when(this.modal, (el) => el.child(ui.modal(this.modal, s, t, (m) => this.inputEl(m), {
        yes: (cx) => this.confirmYes(cx),
        no: (cx) => {
          this.modal = null;
          this.handle.focus();
          cx.notify();
        },
      })));
  }
}
