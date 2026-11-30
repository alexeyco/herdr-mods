// ui/render.js: every element the review draws, as functions of the session
// and the theme. No state lives here; handlers come in through hooks so the
// view owns focus, scrolls and modals.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { theme } from "herdr";
import { BINDINGS } from "../core/keys.js";
import { syntaxColors } from "../core/syntax.js";
import { wrappedLines } from "../core/diff.js";
import {
  ROW_H, TREE_ROW_H, TEXT, SMALL, TREE_W, RADIUS, CHAR_W, codeFont, codeSize, rowHeight,
  row, badge, segment, segmentIcon, keycap, popupPanel, scrim, popupTitle, hint, commentIcon, button,
  diffTint, tint, Chevron, FileIcon,
} from "./kit.js";

const FILTERS = [["unstaged", "Unstaged", "1"], ["staged", "Staged", "2"], ["all", "All", "3"]];

export function header(s, t) {
  return h_flex()
    .h(36)
    .px(10)
    .gap(8)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .child(div().flex_1())
    // The branch as Herdr's own footer draws it: icon plus name, muted.
    .child(h_flex().gap(6).items_center().text_size(11.8).text_color(t.muted)
      .child(svg("mods/workspace-chrome/branch.svg").size(13))
      .child(s.branch))
    .child(div().flex_1())
    .child(h_flex().gap(6).items_center()
      .child(commentIcon(14).text_color(s.annotations.size ? t.accent : t.dim))
      .child(div().text_color(t.muted).child(String(s.annotations.size))));
}

export function body(s, t, h, hooks, icons, editing, editEl, size, editScroll) {
  return h_flex().h(h).items_start()
    .when(s.view.tree, (el) => el.child(treePane(s, t, h, hooks, icons)))
    .child(diffPane(s, t, h, hooks, icons, editing, editEl, size, editScroll));
}

// The left sub-header: the filter switcher, three modes left, the untracked
// and unreviewed toggles right, each with its key in a keycap.
function treeBar(s, t, hooks) {
  return h_flex()
    .h(28)
    .px(8)
    .gap(4)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .children(FILTERS.map(([value, label, key]) =>
      segment(label, s.filter === value, (e, cx) => hooks.onFilter(value, cx), key)))
    .child(div().flex_1())
    .child(segmentIcon(s.untracked ? "eye" : "eye-off", s.untracked, hooks.onUntracked, "u", "Untracked files"))
    .child(segmentIcon("check", s.hideReviewed, hooks.onUnreviewed, "F", "Only unreviewed files"));
}

function treePane(s, t, h, hooks, icons) {
  return v_flex()
    .w(TREE_W)
    .min_w(120)
    .h(h)
    .border_r(1)
    .border_color(t.border)
    .child(treeBar(s, t, hooks))
    .child(
      v_flex().relative().h(Math.max(0, h - 28))
        .child(
          v_virtual_list("revue-tree", s.rows.length, TREE_ROW_H,
            (i) => s.rows[i].node.path,
            (range) => s.rows.slice(range.start, range.end).map(({ node, depth }, k) => treeRow(s, t, node, depth, range.start + k, icons)))
            .track_scroll(hooks.treeScroll)
            .on_item_click(hooks.onTreeClick),
        )
        .child(Scrollbar.vertical("revue-tree").absolute().inset_0()),
    );
}

function treeRow(s, t, node, depth, index, icons) {
  const marked = index === s.treeCursor && s.pane === "tree";
  const open = !s.collapsed.has(node.path);
  const comments = node.dir ? 0 : s.annotations.countFor(node.path);
  return h_flex()
    .id(`tree-${node.path}`)
    .h(TREE_ROW_H)
    .pl(8 + depth * 20)
    .pr(8)
    .gap(6)
    .min_w(0)
    .items_center()
    .text_size(12)
    .when(marked, (el) => el.bg(t.selected))
    .child(node.dir ? Chevron(open) : div().w(14).flex_none())
    .child(FileIcon({ icons, path: node.path, dir: node.dir, open, color: t.muted, t }))
    .child(div().flex_1().min_w(0).truncate()
      .text_color(node.dir ? t.muted : s.reviewed.has(node.path) ? t.dim : t.foreground)
      .when(!node.dir && s.reviewed.has(node.path), (el) => el.line_through())
      .child(node.name))
    .when(comments > 0, (el) => el.child(h_flex().gap(3).items_center()
      .child(commentIcon(11).text_color(t.accent))
      .child(badge(String(comments), t.accent))));
}

// The right sub-header: the file's icon and name left, the Wrap
// switcher right with its key in a tooltip.
function diffBar(s, t, hooks, icons) {
  return h_flex()
    .h(28)
    .px(8)
    .gap(6)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .when(Boolean(s.selected), (el) => el
      .child(FileIcon({ icons, path: s.selected, dir: false, color: t.muted, t }))
      .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().child(s.selected)))
    .when(!s.selected, (el) => el.child(div().flex_1().text_size(12).text_color(t.muted).child("No file selected")))
    .child(segment("Wrap", s.view.wrap, hooks.onWrap, "w"));
}

function diffPane(s, t, h, hooks, icons, editing, editEl, size, editScroll) {
  const count = s.diffRows.length;
  const listH = Math.max(0, h - 28);
  const cs = codeSize();
  const paneW = Math.max(200, (size?.width ?? 900) - TREE_W - 1);
  const cellW = paneW - (cs * 5.6 + cs + 16);
  const chars = Math.max(20, Math.floor(cellW / (cs * CHAR_W)));
  // One virtual list in both modes: the per-row size array carries wrapped
  // heights, and the scroll handle can reveal the cursor in either.
  const listEl = v_virtual_list("revue-diff", count, s.diffRows.map((r) => rowHeightFor(s, r, chars)), (i) => `r${i}`,
    (range) => s.diffRows.slice(range.start, range.end).map((r, k) => diffRow(s, t, r, range.start + k, chars, editing)))
    .track_scroll(hooks.diffScroll);
  return v_flex().flex_1().min_w(0).h(h)
    .font_family(codeFont())
    .text_size(codeSize())
    .child(diffBar(s, t, hooks, icons))
    .child(
      editing && editing.target.file === s.selected
        ? editWindow(s, t, listH, hooks, editing, editEl, chars, editScroll)
        : v_flex().relative().h(listH)
          .when(count > 0, (el) => el
            .child(listEl.on_item_click(hooks.onDiffClick))
            .child(Scrollbar.vertical("revue-diff").absolute().inset_0()))
          .when(count === 0, (el) => el.child(
            div().flex_1().flex().items_center().justify_center().text_color(t.muted)
              .child(s.selected ? "No changes in this file" : "Select a file in the tree")),
          ),
    );
}

// While editing, the diff is a plain scrollable window around the target
// line (virtual lists forbid handlers in their renderers), and the editor
// row sits directly under the line it comments.
function editWindow(s, t, h, hooks, editing, editEl, chars, editScroll) {
  const at = s.diffRows.findIndex((r) => {
    const l = s.rowLine(r);
    return l && editing.target.file === s.selected
      && (l.type === "-" ? l.oldLine : l.newLine) === editing.target.line;
  });
  const from = Math.max(0, at - 20);
  const to = Math.min(s.diffRows.length, at + 40);
  const rows = [];
  if (at === -1) rows.push(editRow(t, editing, editEl, hooks));
  for (let i = from; i < to; i++) {
    rows.push(div().id(`w${i}`).child(diffRow(s, t, s.diffRows[i], i, chars, editing))
      .on_click((_e, cx) => hooks.onDiffClick(`r${i}`, cx)));
    if (i === at) rows.push(editRow(t, editing, editEl, hooks));
  }
  return v_flex().relative().h(h).overflow_y_scrollbar().track_scroll(editScroll).children(rows);
}

function editRow(t, editing, editEl, hooks) {
  return h_flex().h(34).flex_none().px(8).gap(6).items_center()
    .child(commentIcon(12).text_color(t.accent))
    .child(badge(editing.target.line === 0 ? "file" : `:${editing.target.line}`, t.accent))
    .child(editEl)
    .child(keycap("Enter"))
    .child(hint("Esc cancels"));
}

// Wrapped rows keep the same pitch as unwrapped ones: the height is the
// word-wrap line count times the row height, not the text's natural box.
function rowHeightFor(s, r, chars) {
  if (!s.view.wrap || r.kind !== "line") return rowHeight();
  return wrappedLines(r.text, chars) * rowHeight();
}

// One side of a row: gutter, comment lane, coloured runs.
function codeCell(s, t, side, old, index) {
  const cs = codeSize();
  // An absent side is a quiet raised bed, never a hole that swallows the
  // neighbour's gutter.
  if (!side) return div().flex_1().min_w(0).h_full().bg(t.raised);
  const SYNTAX = syntaxColors(t);
  const base = side.type === "+" ? t.ansi2 : side.type === "-" ? t.ansi1 : t.foreground;
  const runs = side.runs ?? [{ text: side.text, kind: null }];
  const annotated = s.selected && s.annotations.get(s.selected, old ? side.oldLine : side.newLine, side.type);
  return h_flex().flex_1().min_w(0).h_full().gap(8).items_center()
    .when(s.view.wrap, (el) => el.items_start())
    .when(!old && side.type === "+", (el) => el.bg(diffTint(t.ansi2)))
    .when(old && side.type === "-", (el) => el.bg(diffTint(t.ansi1)))
    .when(s.view.lineNumbers, (el) => el
      .child(div().w(cs * 2.8).flex_none().text_right().pr(6).line_height(`${rowHeight()}px`)
        .text_color(side.type === "-" ? tint(t.ansi1, "cc") : t.dim)
        .when(side.type === "-", (e) => e.bg(tint(t.ansi1, "30")))
        .child(side.oldLine == null ? "" : String(side.oldLine)))
      .child(div().w(cs * 2.8).flex_none().text_right().pr(6).line_height(`${rowHeight()}px`)
        .text_color(side.type === "+" ? tint(t.ansi2, "cc") : t.dim)
        .when(side.type === "+", (e) => e.bg(tint(t.ansi2, "30")))
        .child(side.newLine == null ? "" : String(side.newLine))))
    .child(div().w(cs).flex_none().child(annotated ? commentIcon(12).text_color(t.accent) : ""))
    .child(
      s.view.wrap
        ? div().flex_1().min_w(0).child(
            h_flex().flex_wrap()
              .children(runs.map((run) =>
                div()
                  .whitespace_normal()
                  .line_height(`${rowHeight()}px`)
                  .text_color(SYNTAX[run.kind] ?? base)
                  .child(run.text || " "))),
          )
        : div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().child(
            h_flex().ml(-(s.diffX * cs * CHAR_W))
              .children(runs.map((run) =>
                div()
                  .flex_none()
                  .whitespace_nowrap()
                  .line_height(`${rowHeight()}px`)
                  .text_color(SYNTAX[run.kind] ?? base)
                  .child(run.text || " "))),
          ),
    );
}

function diffRow(s, t, r, index, chars, editing) {
  const cs = codeSize();
  if (r.kind === "folded") {
    return h_flex().id(`r${index}`).h(rowHeight()).px(12).items_center()
      .child(div().text_size(SMALL).text_color(t.dim).child(`⋯ ${r.count} lines`));
  }
  if (r.kind === "comment") {
    return h_flex().id(`r${index}`).h(rowHeight()).pl(cs * 5.6 + 16 + cs + 8).pr(8).gap(6).items_center()
      .child(commentIcon(12).text_color(t.accent))
      .when(r.file, (el) => el.child(badge("file", t.accent)))
      .child(div().flex_1().min_w(0).truncate().text_size(SMALL).text_color(t.muted).child(r.text));
  }
  const cursor = index === s.diffCursor && s.pane === "diff";
  const editTarget = editing && editing.target.file === s.selected && r.kind === "line"
    && (r.type === "-" ? r.oldLine : r.newLine) === editing.target.line;
  return h_flex().id(`r${index}`).h(rowHeightFor(s, r, chars)).items_center().overflow_hidden()
    .when(cursor, (el) => el.bg(t.selected))
    .when(editTarget, (el) => el.bg(diffTint(t.accent)))
    .child(codeCell(s, t, r, r.type === "-", index));
}

// The footer: every key the review answers to, in a keycap, clickable.
export function statusBar(s, t, hooks, editing) {
  // The footer teaches the keys that matter right now: the comment editor's
  // keys while editing, otherwise quit/discard/reload plus what Space does
  // in the active pane.
  const items = editing
    ? [["Enter", "save", null], ["Esc", "cancel", null]]
    : [["q", "send", "quit"], ["Q", "discard", "discard_quit"], ["R", "reload", "reload"],
      ["Space", s.pane === "diff" ? "reviewed + next" : "mark reviewed", "mark_reviewed"]];
  return h_flex().h(24).px(10).gap(11).items_center().border_t(1).border_color(t.border)
    .children(items.map(([key, label, action]) =>
      h_flex().id(`foot-${key}`).gap(6).items_center()
        .when(Boolean(action), (el) => el.cursor_pointer()
          .hover((st) => st.opacity(0.85))
          .on_click((_e, cx) => hooks.onAction(action, cx)))
        .child(keycap(key))
        .child(div().text_size(11).text_color(t.muted).child(label))))
    .child(div().flex_1())
    .child(hint(`${s.order.length} files · ${s.reviewed.size} reviewed`));
}

// A hint line of keycap + label pairs, as the example mod draws them.
function hintKeys(pairs) {
  const t = theme();
  return h_flex().gap(10).items_center()
    .children(pairs.map(([key, label]) =>
      h_flex().gap(6).items_center()
        .child(keycap(key))
        .child(div().text_size(11).text_color(t.muted).child(label))));
}

export function modal(m, s, t, inputEl, actions) {
  if (m.kind === "picker") {
    const matches = s.pickerMatches(m.state.value()).slice(0, 8);
    return scrim().child(popupPanel(560)
      .child(popupTitle("Jump to file"))
      .child(inputEl(m))
      .children(matches.map((p, i) => div().text_color(i === 0 ? t.foreground : t.muted).truncate().child(p)))
      .child(h_flex().justify_end().gap(8).items_center()
        .child(hintKeys([["Enter", "jump to first match"]]))
        .child(button("picker-cancel", "Cancel", "raised", (_e, cx) => actions.no(cx)))));
  }
  if (m.kind === "list") {
    const entries = s.annotations.list();
    return scrim().child(popupPanel(640)
      .child(popupTitle(`Annotations (${entries.length})`))
      .children(entries.map((a, i) =>
        row(`ann-${i}`, i === m.cursor)
          .child(div().flex_1().truncate().child(`${a.file}${a.line ? ":" + a.line : " (file-level)"}`))
          .child(div().w(240).truncate().text_color(t.muted).child(a.text))))
      .child(h_flex().justify_end().gap(8).items_center()
        .child(hintKeys([["Enter", "jump"]]))
        .child(button("list-close", "Close", "raised", (_e, cx) => actions.no(cx)))));
  }
  if (m.kind === "info") {
    const lines = [
      `Mode: ${s.filter}${s.untracked ? " + untracked" : ""}${s.annotatedOnly ? " · annotated only" : ""}${s.hideReviewed ? " · unreviewed only" : ""}`,
      `Repository: ${s.source?.root ?? ""}`,
      `Branch: ${s.branch}`,
      `Files: ${s.order.length} · Annotations: ${s.annotations.size} · Reviewed: ${s.reviewed.size}`,
      `View: ${[s.view.collapsed && "collapsed", s.view.compact && "compact", s.view.wrap && "wrap", !s.view.tree && "no tree", !s.view.lineNumbers && "no line numbers"].filter(Boolean).join(", ") || "plain"}`,
    ];
    return scrim().child(popupPanel(520)
      .child(popupTitle("Review info"))
      .children(lines.map((l) => div().text_color(t.muted).child(l)))
      .child(h_flex().justify_end().gap(8).items_center()
        .child(hintKeys([["Enter", "close"]]))
        .child(button("info-close", "Close", "raised", (_e, cx) => actions.no(cx)))));
  }
  if (m.kind === "help") {
    return scrim().child(popupPanel(560)
      .child(popupTitle("Keys"))
      .child(v_flex().gap(4).children(BINDINGS.map((b) =>
        h_flex().gap(8).items_center()
          .child(keycap((b.keys ?? b.chars).join(" / ")))
          .child(div().text_size(SMALL).text_color(t.muted).child(b.action.replaceAll("_", " "))))))
      .child(h_flex().justify_end().gap(8).items_center()
        .child(hintKeys([["Enter", "close"]]))
        .child(button("help-close", "Close", "raised", (_e, cx) => actions.no(cx)))));
  }
  if (m.kind === "confirm") {
    return scrim().child(popupPanel(420)
      .child(popupTitle(m.text))
      .child(h_flex().justify_end().gap(8).text_size(12)
        .child(button("confirm-no", "Cancel", "raised", (_e, cx) => actions.no(cx)))
        .child(button("confirm-yes", m.action === "reload" ? "Reload" : "Discard", "solid", (_e, cx) => actions.yes(cx))))
      .child(hintKeys([["Enter", "confirm"]])));
  }
  return div();
}
