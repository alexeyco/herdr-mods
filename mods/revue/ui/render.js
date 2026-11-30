// ui/render.js: every element the review draws, as functions of the session
// and the theme. No state lives here; handlers come in through hooks so the
// view owns focus, scrolls and modals. theme() is a presentation input (see
// kit.js); gateway I/O stays in adapters/.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, v_virtual_list, h_resizable, resizable_panel, Scrollbar } from "gpui-base";
import { syntaxColors } from "../core/syntax.js";
import { wrapRuns } from "../core/diff.js";
import { CHAR_W, GUTTER_W, LANE_W, CELL_GAP, textStart, wrapChars, rowHeightFor } from "../core/layout.js";
import {
  TREE_ROW_H, ROW_H, SMALL, TREE_W, codeFont, codeSize, rowHeight,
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
    // 11.8px is an audited exception: it matches that footer's caption.
    .child(h_flex().gap(6).items_center().text_size(11.8).text_color(t.muted)
      .child(svg("mods/revue/icons/branch.svg").size(13))
      .child(s.branch))
    .child(div().flex_1())
    .child(h_flex().gap(6).items_center()
      .when(s.refreshing, (el) => el.child(hint("refreshing…")))
      .child(commentIcon(14).text_color(s.annotations.size ? t.accent : t.dim))
      .child(div().text_color(t.muted).child(String(s.annotations.size))));
}

// The body is a resizable master–detail: the tree keeps a minimum, a
// preferred start and a maximum; the diff takes the surplus. With the tree
// hidden the group has one panel, under its own stable id so the retained
// split of the two-panel group is never applied to it.
export function body(s, t, h, hooks, icons, editing, editEl, diffW, editScroll) {
  const diff = resizable_panel().child(diffPane(s, t, h, hooks, icons, editing, editEl, diffW, editScroll));
  if (!s.view.tree) return h_resizable("revue-body-wide").h(h).child(diff);
  return h_resizable("revue-body").h(h)
    .child(resizable_panel().size(TREE_W).size_range(160, 480).child(treePane(s, t, h, hooks, icons)))
    .child(diff);
}

// The left sub-header: the filter switcher, three modes left, the untracked
// and unreviewed toggles right, each with its key in a keycap. The active
// pane's sub-header carries the stronger hairline.
function treeBar(s, t, hooks) {
  return h_flex()
    .h(28)
    .flex_none()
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
  // The panel owns the width along the split; the pane fills it, so the
  // sub-header and the list span the whole pane, not their content.
  return v_flex()
    .flex_1()
    .min_w(0)
    .h(h)
    .child(treeBar(s, t, hooks))
    .child(
      v_flex().relative().h(Math.max(0, h - 28))
        .when(s.rows.length > 0, (el) => el
          .child(
            v_virtual_list("revue-tree", s.rows.length, TREE_ROW_H,
              (i) => s.rows[i].node.path,
              (range) => s.rows.slice(range.start, range.end).map(({ node, depth }, k) => treeRow(s, t, node, depth, range.start + k, icons)))
              .track_scroll(hooks.treeScroll)
              .on_item_click(hooks.onTreeClick),
          )
          .child(Scrollbar.vertical("revue-tree").absolute().inset_0()))
        .when(s.rows.length === 0, (el) => el.child(
          v_flex().flex_1().items_center().justify_center().gap(4)
            .child(div().text_color(t.muted).child("No files"))
            .child(hint("1 unstaged · 2 staged · 3 all · F unreviewed")),
        )),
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
    .when(!marked, (el) => el.hover((e) => e.bg(t.hover)))
    // A folder leads with its chevron slot; a file leads with its icon in
    // that same column, so a nested file's icon
    // sits under its parent folder's icon, not a slot further right.
    .when(node.dir, (el) => el.child(Chevron(open)))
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
    .flex_none()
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

function diffPane(s, t, h, hooks, icons, editing, editEl, diffW, editScroll) {
  const count = s.diffRows.length;
  const cs = codeSize();
  // The wrap column comes from the pane's measured width, so a dragged
  // divider or a hidden tree changes it; the fallback covers the first frame.
  const chars = wrapChars(Math.max(200, diffW ?? 900), cs, s.view.lineNumbers);
  // One virtual list in both modes: without wrap every row is the same
  // height and one number crosses the boundary; wrapped rows carry a cached
  // per-row array (the view owns the cache).
  const listEl = v_virtual_list("revue-diff", count, hooks.diffHeights(s, chars), (i) => s.rowKey(s.diffRows[i]),
    (range) => s.diffRows.slice(range.start, range.end).map((r, k) => diffRow(s, t, r, range.start + k, chars, editing)))
    .track_scroll(hooks.diffScroll);
  const emptyTitle = s.selected ? "No changes in this file"
    : s.order.length ? "Select a file in the tree" : "No changes in this mode";
  return v_flex().flex_1().min_w(0).h(h)
    .font_family(codeFont())
    .text_size(codeSize())
    .on_size_change((size, cx) => hooks.onDiffSize(size, cx))
    .child(diffBar(s, t, hooks, icons))
    .child(
      editing && editing.target.file === s.selected
        ? editWindow(s, t, Math.max(0, h - 28), hooks, editing, editEl, chars, editScroll)
        : v_flex().relative().h(Math.max(0, h - 28))
          .when(count > 0, (el) => el
            .child(listEl.on_item_click(hooks.onDiffClick))
            .child(Scrollbar.vertical("revue-diff").absolute().inset_0()))
          .when(count === 0, (el) => el.child(
            v_flex().flex_1().items_center().justify_center().gap(4)
              .child(div().text_color(t.muted).child(emptyTitle))
              .when(!s.selected && !s.order.length, (e) => e.child(hint("2 staged · 3 all files · R reload"))),
          )),
    );
}

// While editing, the diff is a plain scrollable window around the target
// line (virtual lists forbid handlers in their renderers), and the editor
// row sits directly under the line it comments.
function editWindow(s, t, h, hooks, editing, editEl, chars, editScroll) {
  // The plain window the diff shows while editing: it starts at the row
  // currently on top (so opening the editor never moves the view) and runs
  // far enough to cover the viewport plus the editor slot.
  const heights = hooks.diffHeights(s, chars);
  const hAt = (i) => (Array.isArray(heights) ? heights[i] : heights);
  const off = hooks.diffScroll.offset().y;
  const vp = hooks.diffScroll.viewport_size().height;
  const { from, to, at } = s.editWindowRange(editing.target, off, vp, heights, rowHeight());
  let acc = 0;
  for (let i = 0; i < from; i++) acc += hAt(i);
  const rows = [];
  if (at === -1 || at < from) rows.push(editRow(t, editing, editEl));
  for (let i = from; i < to; i++) {
    const key = s.rowKey(s.diffRows[i]);
    rows.push(div().id(`w-${key}`).child(diffRow(s, t, s.diffRows[i], i, chars, editing))
      .on_click((_e, cx) => hooks.onDiffClick(key, cx)));
    if (i === at) rows.push(editRow(t, editing, editEl));
  }
  // Align pixel-for-pixel with the list's current offset: the window's first
  // row starts a fraction above the viewport top, so shift it back up.
  if (rows.length) rows[0] = rows[0].mt(-(off - acc));
  return v_flex().relative().h(h).overflow_y_scrollbar().track_scroll(editScroll).children(rows);
}

function editRow(t, editing, editEl) {
  return h_flex().h(34).flex_none().px(8).gap(6).items_center()
    .child(commentIcon(12).text_color(t.accent))
    .child(badge(editing.target.line === 0 ? "file" : `:${editing.target.line}`, t.accent))
    .child(editEl)
    .child(keycap("Enter"))
    .child(hint("Esc cancels"));
}

// One row's code: gutter, comment lane, coloured runs. `old` marks the
// deleted side of a change, whose numbers and tint ride the old line.
function codeCell(s, t, side, old, chars) {
  const cs = codeSize();
  const SYNTAX = syntaxColors(t);
  const base = side.type === "+" ? t.ansi2 : side.type === "-" ? t.ansi1 : t.foreground;
  const runs = side.runs ?? [{ text: side.text, kind: null }];
  const annotated = s.selected && s.annotations.get(s.selected, old ? side.oldLine : side.newLine, side.type);
  return h_flex().flex_1().min_w(0).h_full().gap(CELL_GAP).items_center()
    .when(s.view.wrap, (el) => el.items_start())
    .when(!old && side.type === "+", (el) => el.bg(diffTint(t.ansi2)))
    .when(old && side.type === "-", (el) => el.bg(diffTint(t.ansi1)))
    .when(s.view.lineNumbers, (el) => el
      .child(div().w(cs * GUTTER_W).h_full().flex_none().text_right().pr(6).line_height(`${rowHeight()}px`)
        .text_color(side.type === "-" ? tint(t.ansi1, "cc") : t.dim)
        .when(side.type === "-", (e) => e.bg(tint(t.ansi1, "30")))
        .child(side.oldLine == null ? "" : String(side.oldLine)))
      .child(div().w(cs * GUTTER_W).h_full().flex_none().text_right().pr(6).line_height(`${rowHeight()}px`)
        .text_color(side.type === "+" ? tint(t.ansi2, "cc") : t.dim)
        .when(side.type === "+", (e) => e.bg(tint(t.ansi2, "30")))
        .child(side.newLine == null ? "" : String(side.newLine))))
    .child(div().w(cs * LANE_W).flex_none().child(annotated ? commentIcon(12).text_color(t.accent) : ""))
    .child(
      s.view.wrap
        ? div().flex_1().min_w(0).child(
            v_flex().children(wrapRuns(runs, chars).map((line) =>
              h_flex().h(rowHeight()).children(line.map((run) =>
                div()
                  .flex_none()
                  .whitespace_nowrap()
                  .line_height(`${rowHeight()}px`)
                  .text_color(SYNTAX[run.kind] ?? base)
                  .child(run.text || " "))))),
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
  // ElementId from the row's stable key, not its index: inserting a comment
  // row must not rename every row below it (kit/core identity rules).
  const rid = `r-${s.rowKey(r)}`;
  if (r.kind === "folded") {
    return h_flex().id(rid).h(rowHeight()).px(12).items_center()
      .hover((el) => el.bg(t.hover))
      .child(div().text_size(SMALL).text_color(t.dim).child(`⋯ ${r.count} lines`));
  }
  if (r.kind === "comment") {
    const cs = codeSize();
    return h_flex().id(rid).h(rowHeight()).pl(textStart(cs, s.view.lineNumbers)).pr(8).gap(6).items_center()
      .child(commentIcon(12).text_color(t.accent))
      .when(r.file, (el) => el.child(badge("file", t.accent)))
      .child(div().flex_1().min_w(0).truncate().text_size(SMALL).text_color(t.muted).child(r.text));
  }
  if (r.kind === "unreadable") {
    return h_flex().id(rid).h(rowHeight()).px(12).items_center()
      .child(div().text_size(SMALL).text_color(t.muted)
        .child("Could not read this file — it may be larger than Herdr's 1 MiB read limit"));
  }
  const cursor = index === s.diffCursor && s.pane === "diff";
  const editTarget = editing && editing.target.file === s.selected && r.kind === "line"
    && (r.type === "-" ? r.oldLine : r.newLine) === editing.target.line
    && (r.type === editing.target.type || editing.target.type === " ");
  return h_flex().id(rid).h(rowHeightFor(s.view.wrap, r.kind, r.text, chars, rowHeight())).items_center().overflow_hidden()
    .when(cursor, (el) => el.bg(t.selected))
    .when(editTarget, (el) => el.bg(diffTint(t.accent)))
    .when(!cursor && !editTarget, (el) => el.hover((e) => e.bg(t.hover)))
    .child(codeCell(s, t, r, r.type === "-", chars));
}

// The footer: every key the review answers to, in a keycap, clickable.
export function statusBar(s, t, hooks, editing, paneKey) {
  // The footer teaches the keys that matter right now: the comment editor's
  // keys while editing, otherwise reload plus what Space does in the active
  // pane. Delivery has no key: closing the tab sends, and the right hint
  // names what that close will carry. The pane key comes from the live
  // keymap (Tab when installed, else ctrl-p).
  const items = editing
    ? [["Enter", "save", null], ["Esc", "cancel", null]]
    : [["R", "reload", "reload"],
      [paneKey || "ctrl-p", "pane", "toggle_pane"], ["a", "comment", "annotate_line"],
      ["Space", s.pane === "diff" ? "reviewed + next" : "mark reviewed", "mark_reviewed"]];
  return h_flex().h(24).flex_none().px(10).gap(11).items_center().border_t(1).border_color(t.border)
    .children(items.map(([key, label, action]) =>
      h_flex().id(`foot-${key}`).gap(6).items_center()
        .when(Boolean(action), (el) => el
          .hover((st) => st.opacity(0.85))
          .active((st) => st.opacity(0.7))
          .on_click((_e, cx) => hooks.onAction(action, cx)))
        .child(keycap(key))
        .child(div().text_size(11).text_color(t.muted).child(label))))
    .child(div().flex_1().min_w_0().truncate().text_right().text_size(SMALL).text_color(t.dim)
      .child(s.annotations.size
        ? `${s.order.length} files · ${s.reviewed.size} reviewed · close sends ${s.annotations.size}`
        : `${s.order.length} files · ${s.reviewed.size} reviewed`));
}

// A hint line of keycap + label pairs, as the example mod draws them.
function hintKeys(pairs, t) {
  return h_flex().flex_none().gap(10).items_center()
    .children(pairs.map(([key, label]) =>
      h_flex().gap(6).items_center()
        .child(keycap(key))
        .child(div().text_size(11).text_color(t.muted).child(label))));
}

// The body of a popup scrolls inside the panel; title and footer stay put.
// The panel's height is content-driven (max_h only caps it), so the body
// sizes itself and caps its own height: flex_1 here would collapse it to
// zero, a flex basis of 0 contributes nothing to an auto-height parent.
// The body a popup scrolls: a definite-height region (at most twelve rows)
// built on the virtual list, the component that demonstrably scrolls in this
// host, plus a Scrollbar matched by id. Clicks arrive via on_item_click.
function popupList(id, count, rowH, keyFn, renderFn, handle, onClick) {
  const n = Math.max(1, Math.min(count, 12));
  return v_flex().relative().h(n * rowH)
    .child(v_virtual_list(id, count, rowH, keyFn, renderFn).track_scroll(handle).on_item_click(onClick))
    .child(Scrollbar.vertical(id).absolute().inset_0());
}

// A plain definite-height body for short content that never scrolls.
function popupScroll(id, count, kids) {
  const n = Math.max(1, Math.min(count ?? 12, 12));
  return v_flex().relative().h(n * ROW_H + (n - 1) * 4)
    .child(v_flex().id(id).size_full().gap(4).overflow_y_scroll().children(kids))
    .child(Scrollbar.vertical(id).absolute().inset_0());
}

export function modal(m, s, t, actions, scrolls) {
  if (m.kind === "agents") {
    const choices = m.choices ?? [];
    return scrim().child(popupPanel(520)
      .child(popupTitle("Choose the agent to review"))
      .child(popupList("revue-agents", choices.length, ROW_H, (i) => `agent-${i}`,
        (range) => choices.slice(range.start, range.end).map((c, k) => {
          const i = range.start + k;
          return row(`agent-${i}`, i === m.cursor)
            .hover((el) => el.bg(t.hover))
            .child(div().flex_1().truncate().child(c.label));
        }),
        scrolls.agents, (i, cx) => actions.choose(i, cx)))
      .child(h_flex().flex_none().justify_end().gap(8).items_center()
        .child(hintKeys([["↑↓", "choose"], ["Enter", "review"]], t))));
  }
  if (m.kind === "list") {
    const entries = s.annotations.list();
    return scrim().child(popupPanel(640)
      .child(popupTitle(`Annotations (${entries.length})`))
      .child(popupList("revue-annotations", entries.length, ROW_H, (i) => `ann-${i}`,
        (range) => entries.slice(range.start, range.end).map((a, k) => {
          const i = range.start + k;
          return row(`ann-${i}`, i === m.cursor)
            .hover((el) => el.bg(t.hover))
            .child(div().flex_1().truncate().child(a.line ? `${a.file}:${a.line}` : a.file))
            .child(div().w(240).truncate().text_color(t.muted).child(a.text));
        }),
        scrolls.list, (i, cx) => actions.jump(i, cx)))
      .child(h_flex().flex_none().justify_end().gap(8).items_center()
        .child(hintKeys([["↑↓", "choose"], ["Enter", "jump"], ["Esc", "close"]], t))));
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
      .child(popupScroll("revue-info", lines.length, lines.map((l) => div().text_color(t.muted).child(l))))
      .child(h_flex().flex_none().justify_end().gap(8).items_center()
        .child(hintKeys([["Enter", "close"], ["Esc", "close"]], t))
        .child(button("info-close", "Close", "raised", (_e, cx) => actions.no(cx)))));
  }
  if (m.kind === "confirm") {
    const verb = m.action === "reload" ? "Reload" : "Discard";
    return scrim().child(popupPanel(420)
      .child(popupTitle(m.text))
      .child(h_flex().flex_none().justify_end().gap(8).text_size(12)
        .child(button("confirm-no", "Cancel", "raised", (_e, cx) => actions.no(cx)))
        .child(button("confirm-yes", verb, m.action === "reload" ? "solid" : "danger", (_e, cx) => actions.yes(cx))))
      .child(hintKeys([["Esc", "cancel"], ["Enter", verb.toLowerCase()]], t)));
  }
  return div();
}

// A failed snapshot read: what happened, and the way out. The session keeps
// the previous data, so a retry re-reads without losing annotations. The
// pane itself closes through Herdr, never through this panel.
export function errorPanel(s, t, hooks) {
  return v_flex().flex_1().items_center().justify_center().gap(8).px(24)
    .child(div().font_semibold().text_color(t.foreground).child("Could not load the review"))
    .child(div().text_size(SMALL).text_color(t.muted).text_center().child(s.error ?? ""))
    .child(h_flex().gap(8).items_center()
      .child(button("error-retry", "Retry", "solid", (_e, cx) => hooks.onRetry(cx), true)))
    .child(hintKeys([["Enter", "retry"]], t));
}
