// core/session.js: the review session — all state and every operation on it.
// Pure: no Herdr, no gpui. The gateway (adapters/herdr.js) supplies snapshots,
// file contents and delivery; tests supply a stub. The view only renders what
// the session exposes and forwards keys to its operations.
import { parseDiff, parseNameStatus, fileAsAdded, hunkRange } from "./diff.js";
import { buildTree, flattenTree } from "./tree.js";
import { Annotations, formatAnnotations } from "./annotations.js";
import { languageOf, tokenizeLine, WHOLE_FILE_LINES } from "./syntax.js";

/**
 * The source tab the review binds to: its agent, space and repository.
 * @typedef {Object} Source
 * @property {string} tab
 * @property {string} space
 * @property {string} agent
 * @property {string|null} machine
 * @property {string} root
 */

/**
 * One snapshot of one filter, as the gateway reads it.
 * @typedef {Object} Snapshot
 * @property {string} branch
 * @property {string[]} paths - tracked paths (all mode)
 * @property {string} nameStatus - git diff --name-status -z output
 * @property {string} diff - full-context unified diff
 * @property {[string, string|null][]} untracked - [path, content] pairs, null when unreadable
 * @property {string[]} unreadable
 */

/**
 * The unsent review, storage-ready.
 * @typedef {Object} Draft
 * @property {Source} source
 * @property {{ annotations: Object[], reviewed: string[] }} state
 */

/**
 * The outbound port the session needs: snapshots, contents, the draft store
 * and delivery. adapters/herdr.js implements it; tests supply a stub.
 * @typedef {Object} Gateway
 * @property {(source: Source, filter: string, untracked: boolean) => Promise<Snapshot>} snapshot
 * @property {(source: Source, path: string) => Promise<string>} content
 * @property {(source: Source) => boolean} agentAlive
 * @property {(source: Source, message: string) => Promise<void>} send
 * @property {() => Draft|null} loadDraft
 * @property {(draft: Draft) => void} saveDraft
 * @property {() => void} clearDraft
 */

export class ReviewSession {
  /** @param {Gateway} gateway */
  constructor(gateway) {
    this.g = gateway;
    this.source = null;
    this.branch = "";
    this.filter = "unstaged";
    this.untracked = true;
    this.annotatedOnly = false;
    this.files = new Map();
    this.order = [];
    // tokenizeLine is pure in (text, language, open state): its results are
    // cached per file object, so a rebuild reuses the runs it already drew.
    // A reload replaces the file objects, and the entries go with them.
    this.runsCache = new WeakMap();
    this.tree = buildTree([]);
    this.collapsed = new Set();
    this.rows = [];
    this.diffRows = [];
    this.selected = null;
    this.treeCursor = 0;
    this.diffCursor = 0;
    this.diffX = 0;
    this.longestLine = 0;
    this.pane = "tree";
    this.annotations = new Annotations();
    this.reviewed = new Set();
    this.hideReviewed = false;
    this.pendingJump = null;
    this.loading = true;
    this.refreshing = false;
    this.reloadSeq = 0;
    this.error = null;
    this.unreadable = new Set();
    this.lostFiles = [];
    this.view = { collapsed: false, compact: false, wrap: false, tree: true, lineNumbers: true, hunkCollapsed: new Set() };
  }

  // ----- snapshot -----

  // A draft from the same tab restores before the first reload, so
  // annotations read inline and lost-file detection sees them from the start.
  async open(source, filter, draft = null) {
    this.source = source;
    this.filter = filter;
    if (draft?.source?.tab === source.tab) this.restore(draft.state);
    await this.reload();
  }

  // A refresh keeps the previous snapshot on screen: `loading` covers the
  // first open only, `refreshing` drives the quiet indicator. A failed read
  // leaves the old data in place and reports through `error`. Reloads can
  // overlap (fast mode switches, repeated R): a generation number lets a
  // superseded read drop its result instead of overwriting the newer one.
  async reload() {
    const seq = ++this.reloadSeq;
    this.error = null;
    this.refreshing = true;
    if (!this.files.size) this.loading = true;
    let snap;
    try {
      snap = await this.g.snapshot(this.source, this.filter, this.untracked);
    } catch (e) {
      if (seq === this.reloadSeq) this.fail(e.message);
      return;
    }
    if (seq !== this.reloadSeq) return;
    this.branch = snap.branch;
    const files = new Map();
    if (this.filter === "all") {
      for (const path of snap.paths) {
        files.set(path, { path, status: null, hunks: [], newContent: null, oldContent: null, lazy: true });
      }
    } else {
      const statuses = parseNameStatus(snap.nameStatus);
      for (const file of parseDiff(snap.diff)) {
        file.status = statuses.get(file.path) ?? "M";
        files.set(file.path, file);
      }
      for (const [path, content] of snap.untracked) {
        const file = fileAsAdded(path, content ?? "");
        file.status = "?";
        files.set(path, file);
      }
    }
    this.files = files;
    this.unreadable = new Set(snap.unreadable ?? []);
    this.view.hunkCollapsed.clear();
    this.rebuildTree();
    if (!this.selected || !files.has(this.selected)) this.selected = this.order[0] ?? null;
    if (this.selected) await this.ensureContent(this.selected);
    if (seq !== this.reloadSeq) return; // a newer reload took over while content read
    this.buildDiffRows();
    // Annotations are kept across a reload, but a file that left the snapshot
    // can no longer quote its lines: the view warns about these.
    const annotated = new Set(this.annotations.list().map((a) => a.file));
    this.lostFiles = [...annotated].filter((p) => !files.has(p)).sort();
    this.loading = false;
    this.refreshing = false;
  }

  fail(message) {
    this.error = message;
    this.loading = false;
    this.refreshing = false;
  }

  // The surface is up without a snapshot: the host check, or nothing to bind.
  skipLoading() {
    this.loading = false;
  }

  async ensureContent(path) {
    const file = this.files.get(path);
    if (!file?.lazy) return;
    // A newer reload owns the screen: a superseded read drops its result and
    // its failure alike, so a stale error cannot mark the new snapshot's file.
    const seq = this.reloadSeq;
    let content;
    try {
      content = await this.g.content(this.source, path);
    } catch {
      if (seq !== this.reloadSeq) return;
      this.unreadable.add(path);
      file.lazy = false;
      file.newContent = [];
      file.oldContent = [];
      return;
    }
    if (seq !== this.reloadSeq) return;
    const lines = content === "" ? [] : content.split("\n");
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    file.newContent = lines;
    file.oldContent = lines;
    file.lazy = false;
  }

  // ----- tree -----

  rebuildTree() {
    let paths = [...this.files.keys()];
    if (this.annotatedOnly) paths = paths.filter((p) => this.annotations.countFor(p) > 0);
    if (this.hideReviewed) paths = paths.filter((p) => !this.reviewed.has(p));
    this.order = paths.sort((a, b) => a.localeCompare(b));
    this.tree = buildTree(paths);
    this.rows = flattenTree(this.tree, this.collapsed);
    // The highlight names the shown file whenever it is visible: any filter
    // rebuild rests the cursor on it, not on whatever row its old index
    // happened to keep. A file the filter hides leaves the clamped index.
    const at = this.selected ? this.rows.findIndex((r) => r.node.path === this.selected) : -1;
    if (at >= 0) this.treeCursor = at;
    else this.treeCursor = Math.min(this.treeCursor, Math.max(0, this.rows.length - 1));
  }

  toggleFolder(path) {
    if (this.collapsed.has(path)) this.collapsed.delete(path);
    else this.collapsed.add(path);
    this.rows = flattenTree(this.tree, this.collapsed);
  }

  // ----- diff rows -----

  buildDiffRows() {
    const file = this.files.get(this.selected);
    const rows = [];
    this.longestLine = 0;
    if (!file) {
      this.diffRows = rows;
      this.diffCursor = 0;
      return;
    }
    if (this.unreadable.has(this.selected)) {
      this.diffRows = [{ kind: "unreadable" }];
      this.diffCursor = 0;
      return;
    }
    if (file.binary) {
      this.diffRows = [{ kind: "notice", text: "Binary file — its changes are not shown as text" }];
      this.diffCursor = 0;
      return;
    }
    if (file.modeOnly) {
      this.diffRows = [{ kind: "notice", text: "File mode changed — no textual diff" }];
      this.diffCursor = 0;
      return;
    }
    const anns = this.annotations.list().filter((a) => a.file === this.selected && a.line > 0);
    const { prep, comments } = this.rowHelpers(file, anns, rows);
    for (const a of this.annotations.list()) if (a.line === 0 && a.file === this.selected) rows.push({ kind: "comment", text: a.text, hi: -1, line: 0, type: "file", file: true });
    if (!file.hunks.length) this.plainRows(file, rows, prep, comments);
    else if (this.view.collapsed) this.collapsedRows(file, rows, prep, comments, anns);
    else this.hunkRows(file, rows, prep, comments, anns);
    // The longest line is measured once per rebuild: horizontal scroll reads
    // it per keystroke, and a held arrow must not rescan the rows.
    let longest = 0;
    for (const r of rows) if (r.kind === "line" && r.text.length > longest) longest = r.text.length;
    this.longestLine = longest;
    // Keep the cursor on the row it named: inserting a comment row must not
    // slide the cursor onto a neighbour. A row that is gone (a view toggle
    // rebuilt the list) falls back to the clamped index.
    const cursorKey = this.diffRows[this.diffCursor] ? this.rowKey(this.diffRows[this.diffCursor]) : null;
    this.diffRows = rows;
    const at = cursorKey ? rows.findIndex((r) => this.rowKey(r) === cursorKey) : -1;
    this.diffCursor = at >= 0 ? at : Math.min(this.diffCursor, Math.max(0, rows.length - 1));
  }

  // The row helpers the builders share: prep colours a line (the old and
  // new sides each keep their own open comment or string, a hunk starts
  // afresh), comments place a note inline, right after the line or range it
  // names. A note reads on the side it names: a "-" note is keyed by an
  // old-side number, everything else by a new-side number. A context row
  // carries both sides, so it accepts a new-side note by its new number and
  // a "-" note by its old number — never a "-" note by the new number,
  // which would double it.
  rowHelpers(file, anns, rows) {
    const lang = languageOf(file.path);
    const highlight = (file.newContent?.length ?? 0) <= WHOLE_FILE_LINES;
    let before = null;
    let after = null;
    let prevHi = null;
    const prep = (l, hi) => {
      if (hi !== prevHi) {
        before = after = null;
        prevHi = hi;
      }
      let runs;
      if (highlight) {
        const state = l.type === "-" ? before : after;
        let cache = this.runsCache.get(file);
        if (!cache) {
          cache = new Map();
          this.runsCache.set(file, cache);
        }
        // The open state is two booleans: a fixed-width prefix keeps the key
        // unambiguous for any text.
        const key = `${state?.block ? 1 : 0}${state?.tpl ? 1 : 0}${l.text}`;
        let res = cache.get(key);
        if (!res) {
          try {
            res = tokenizeLine(l.text, lang, state);
            cache.set(key, res);
          } catch {
            res = null;
          }
        }
        if (res) {
          runs = res.runs;
          if (l.type === "-") before = res.state;
          else if (l.type === " ") before = after = res.state;
          else after = res.state;
        }
      }
      return { ...l, hi, runs };
    };
    const afterLine = new Map();
    for (const a of anns) {
      const at = a.endLine ?? a.line;
      if (!afterLine.has(at)) afterLine.set(at, []);
      afterLine.get(at).push(a);
    }
    const comments = (l, hi) => {
      const push = (a) => rows.push({ kind: "comment", text: a.text, hi, line: a.line, type: a.type });
      const primary = l.type === "-" ? l.oldLine : l.newLine;
      for (const a of afterLine.get(primary) ?? []) {
        if (a.type === l.type || (l.type === " " && a.type !== "-")) push(a);
      }
      if (l.type === " " && l.oldLine != null) {
        for (const a of afterLine.get(l.oldLine) ?? []) {
          if (a.type === "-") push(a);
        }
      }
    };
    return { prep, comments };
  }

  // No hunks: the whole file reads as context (All mode, untracked files).
  plainRows(file, rows, prep, comments) {
    (file.newContent ?? []).forEach((text, i) => {
      const c = prep({ type: " ", text, oldLine: i + 1, newLine: i + 1 }, -1);
      rows.push({ kind: "line", ...c });
      comments(c, -1);
    });
  }

  // Collapsed: the new file with its changed lines tinted. A "-" note (which
  // names an old number) still reads at its deletion point in this view.
  collapsedRows(file, rows, prep, comments, anns) {
    const changed = new Map();
    // Where each old-side line sits in the new file.
    const oldToNew = new Map();
    for (const h of file.hunks) {
      let lastNew = h.newStart - 1;
      for (const l of h.lines) {
        if (l.type === "-") { oldToNew.set(l.oldLine, lastNew); continue; }
        if (l.type !== " " && l.newLine) changed.set(l.newLine, l.type);
        if (l.oldLine != null && l.newLine) oldToNew.set(l.oldLine, l.newLine);
        if (l.newLine) lastNew = l.newLine;
      }
    }
    const deletedAt = new Map();
    for (const a of anns) {
      if (a.type !== "-") continue;
      const at = oldToNew.get(a.endLine ?? a.line);
      if (at == null) continue;
      if (!deletedAt.has(at)) deletedAt.set(at, []);
      deletedAt.get(at).push(a);
    }
    const emitDeleted = (at) => {
      for (const a of deletedAt.get(at) ?? []) rows.push({ kind: "comment", text: a.text, hi: -1, line: a.line, type: a.type });
    };
    emitDeleted(0);
    (file.newContent ?? []).forEach((text, i) => {
      const c = prep({ type: changed.get(i + 1) ?? " ", text, oldLine: null, newLine: i + 1 }, -1);
      rows.push({ kind: "line", ...c });
      comments(c, -1);
      emitDeleted(i + 1);
    });
  }

  // Hunks: each hunk's lines, folded to one placeholder or compacted to the
  // changed lines plus five rows of context around them.
  hunkRows(file, rows, prep, comments, anns) {
    file.hunks.forEach((h, hi) => {
      if (this.view.hunkCollapsed.has(hi)) {
        rows.push({ kind: "folded", hi, count: h.lines.length });
        // A folded hunk keeps its comments visible, each side by its own
        // numbers: a deletion-only hunk has no new numbers at all.
        const news = h.lines.filter((l) => l.newLine != null).map((l) => l.newLine);
        const olds = h.lines.filter((l) => l.oldLine != null).map((l) => l.oldLine);
        const within = (nums, n) => nums.length > 0 && n >= nums[0] && n <= nums[nums.length - 1];
        for (const a of anns) {
          if (within(a.type === "-" ? olds : news, a.line)) rows.push({ kind: "comment", text: a.text, hi, line: a.line, type: a.type });
        }
        return;
      }
      let lines = h.lines;
      if (this.view.compact) {
        const keep = new Set();
        lines.forEach((l, i) => {
          if (l.type === " ") return;
          for (let j = Math.max(0, i - 5); j <= Math.min(lines.length - 1, i + 5); j++) keep.add(j);
        });
        lines = lines.filter((_, i) => keep.has(i));
      }
      for (const l of lines) {
        rows.push({ kind: "line", ...prep(l, hi) });
        comments(l, hi);
      }
    });
  }

  // A row's stable identity: line rows by their sides' numbers, comments by
  // the annotation they show, folds by hunk. Index keys would rename every
  // row when a comment inserts one, and a click queued before the rebuild
  // would land on whatever slid into that index.
  rowKey(r) {
    if (r.kind === "line") return `l:${r.type}:${r.oldLine ?? ""}:${r.newLine ?? ""}`;
    if (r.kind === "folded") return `f:${r.hi}`;
    if (r.kind === "comment") return `c:${r.line}:${r.type}:${r.hi}`;
    return r.kind;
  }

  // The line a row stands for, or null for comments and folds.
  rowLine(r) {
    return r.kind === "line" ? r : null;
  }

  lineRows() {
    return this.diffRows.map((r, i) => ({ r: this.rowLine(r), i })).filter(({ r }) => r);
  }

  cursorLine() {
    return this.rowLine(this.diffRows[this.diffCursor]);
  }

  annotationLine(row) {
    return row.type === "-" ? row.oldLine : row.newLine;
  }

  // ----- selection and jumps -----

  // Selecting shows the file from where the cursor stands: at the top, or at
  // a pending jump's line. The returned position is what the view scrolls to.
  async select(path) {
    this.selected = path;
    this.diffCursor = 0;
    this.diffX = 0;
    // The tree highlight names the shown file: rest the tree cursor on it
    // whenever it is visible, so hiding or advancing never strands it.
    const row = this.rows.findIndex((r) => r.node.path === path);
    if (row >= 0) this.treeCursor = row;
    await this.ensureContent(path);
    // A new file starts at the top: drop the old rows so the cursor-preserving
    // rebuild cannot match a key from the previous file.
    this.diffRows = [];
    this.buildDiffRows();
    return this.applyPendingJump() ?? { pane: "diff", index: this.diffCursor };
  }

  applyPendingJump() {
    if (!this.pendingJump || this.pendingJump.file !== this.selected) return null;
    const { line } = this.pendingJump;
    this.pendingJump = null;
    const found = this.lineRows().find(({ r }) => r.newLine === line || r.oldLine === line);
    if (found) {
      this.diffCursor = found.i;
      this.pane = "diff";
      return { pane: "diff", index: found.i };
    }
    return null;
  }

  jumpToAnnotation(a) {
    this.pendingJump = { file: a.file, line: a.line };
    return this.select(a.file);
  }

  async stepFile(delta) {
    const i = this.order.indexOf(this.selected);
    // A hidden current file (the unreviewed filter just took it) leaves the
    // tree cursor at its old slot, which now holds the following file: step
    // from there instead of jumping back to the first file.
    const from = i === -1 ? Math.min(this.treeCursor, this.order.length - 1) : i;
    const step = i === -1 && delta > 0 ? 0 : delta;
    const next = this.order[Math.min(this.order.length - 1, Math.max(0, from + step))];
    if (next) return this.select(next);
    return null;
  }

  stepHunk(delta) {
    const rows = this.diffRows;
    const starts = [];
    let prevHi = null;
    rows.forEach((r, i) => {
      if (!this.rowLine(r)) return;
      if (r.hi !== prevHi) starts.push({ i, hi: r.hi });
      prevHi = r.hi;
    });
    if (!starts.length) return null;
    const curHi = rows[this.diffCursor]?.hi ?? -1;
    const target = delta > 0
      ? starts.find((s) => s.hi > curHi)
      : [...starts].reverse().find((s) => s.hi < curHi);
    if (!target) return null;
    this.diffCursor = target.i;
    return this.diffCursor;
  }

  async stepAnnotation(delta) {
    const list = this.annotations.list();
    if (!list.length) return null;
    const cur = this.cursorLine();
    const here = cur ? list.findIndex((a) => a.file === this.selected && a.line === this.annotationLine(cur)) : -1;
    const next = list[Math.min(list.length - 1, Math.max(0, (here === -1 ? (delta > 0 ? -1 : 0) : here) + delta))];
    if (!next) return null;
    await this.jumpToAnnotation(next);
    return this.diffCursor;
  }

  async move(delta) {
    if (this.pane === "tree") {
      this.treeCursor = this.rows.length ? Math.min(this.rows.length - 1, Math.max(0, this.treeCursor + delta)) : 0;
      // Moving onto a file shows it at once; Enter is only for folders.
      const node = this.rows[this.treeCursor]?.node;
      if (node && !node.dir && node.path !== this.selected) await this.select(node.path);
      return { pane: "tree", index: this.treeCursor };
    }
    const lines = this.lineRows();
    if (!lines.length) return null;
    const at = lines.findIndex(({ i }) => i === this.diffCursor);
    const next = lines[Math.min(lines.length - 1, Math.max(0, (at === -1 ? 0 : at) + delta))];
    this.diffCursor = next.i;
    return { pane: "diff", index: this.diffCursor };
  }

  // ----- annotations -----

  // Annotating replaces the note on the same line. Submitting an empty text
  // clears it: an emptied editor means "remove this comment", not silence.
  annotate(target, text) {
    if (!text) {
      if (this.annotations.delete(target.file, target.line, target.type)) this.buildDiffRows();
      return;
    }
    let endLine = null;
    if (/\bhunk\b/i.test(text) && target.line > 0) {
      const range = hunkRange(this.files.get(target.file), target.line, target.type);
      if (range) endLine = range[1];
    }
    this.annotations.set({ file: target.file, line: target.line, endLine, type: target.type, text });
    this.buildDiffRows();
  }

  deleteAtCursor() {
    const r = this.cursorLine();
    if (r && this.selected && this.annotations.delete(this.selected, this.annotationLine(r), r.type)) this.buildDiffRows();
  }

  markReviewed() {
    const target = this.pane === "tree" ? this.rows[this.treeCursor]?.node : null;
    const path = target && !target.dir ? target.path : this.selected;
    if (!path) return;
    if (this.reviewed.has(path)) this.reviewed.delete(path);
    else this.reviewed.add(path);
    if (this.hideReviewed) this.rebuildTree();
  }

  // ----- persistence -----

  // A plain, storage-ready picture of the review: what is unsent now.
  serialize() {
    return {
      annotations: this.annotations.list().map(({ file, line, endLine, type, text }) => ({ file, line, endLine, type, text })),
      reviewed: [...this.reviewed],
    };
  }

  // Restores a saved picture before the first reload, so annotations read
  // inline and lost-file detection see them from the start.
  restore(state) {
    if (!state) return;
    // Copy each annotation: the saved picture may alias the shared store,
    // and the session must own what it holds.
    for (const a of state.annotations ?? []) this.annotations.set({ ...a });
    for (const p of state.reviewed ?? []) this.reviewed.add(p);
  }

  // ----- view, filters and panes -----

  toggleView(key) {
    if (key === "hunk") {
      const hi = this.diffRows[this.diffCursor]?.hi;
      if (hi >= 0) {
        if (this.view.hunkCollapsed.has(hi)) this.view.hunkCollapsed.delete(hi);
        else this.view.hunkCollapsed.add(hi);
        this.buildDiffRows();
      }
      return;
    }
    this.view[key] = !this.view[key];
    if (key === "collapsed" || key === "compact") this.buildDiffRows();
  }

  togglePane() {
    this.pane = this.pane === "tree" ? "diff" : "tree";
    return this.pane;
  }

  // Returns true when the filter changed and the snapshot must be re-read.
  setFilter(value) {
    if (this.filter === value) return false;
    this.filter = value;
    return true;
  }

  // Untracked files belong to the unstaged mode only; returns true when the
  // toggle took effect and the snapshot must be re-read.
  toggleUntracked() {
    if (this.filter !== "unstaged") return false;
    this.untracked = !this.untracked;
    return true;
  }

  toggleAnnotatedOnly() {
    this.annotatedOnly = !this.annotatedOnly;
    this.rebuildTree();
  }

  toggleHideReviewed() {
    this.hideReviewed = !this.hideReviewed;
    this.rebuildTree();
  }

  // A click on a tree row: move the cursor, fold a folder, or name the file
  // to select. Returns the path the view should select, or null.
  clickTree(path) {
    const i = this.rows.findIndex((r) => r.node.path === path);
    if (i === -1) return null;
    this.treeCursor = i;
    this.pane = "tree";
    const node = this.rows[i].node;
    if (node.dir) {
      this.toggleFolder(node.path);
      return null;
    }
    return node.path;
  }

  // A click on a diff row, by its stable key. A key that no longer names a
  // row — the list rebuilt since the press — is ignored.
  clickDiff(key) {
    const i = this.diffRows.findIndex((r) => this.rowKey(r) === key);
    if (i === -1) return;
    const row = this.diffRows[i];
    if (row.kind === "line") {
      this.diffCursor = i;
      this.pane = "diff";
    } else if (row.kind === "folded") {
      this.diffCursor = i;
      this.toggleView("hunk");
    }
  }

  // Horizontal scroll stays inside the longest line: past it there is only
  // blank space. Either direction means the person is looking at the code, so
  // the diff takes the cursor alike.
  scrollHorizontal(delta) {
    this.diffX = Math.min(this.longestLine, Math.max(0, this.diffX + delta));
    this.pane = "diff";
  }

  // ----- delivery -----

  message() {
    const contents = new Map([...this.files].map(([p, f]) => [p, { newContent: f.newContent ?? [], oldContent: f.oldContent ?? [] }]));
    return formatAnnotations(this.annotations, contents);
  }

  // Mirror the unsent review into the draft store so any copy restores it
  // later, and a pane copy born away from its source can bind to the tab
  // remembered there. An empty review keeps the source alone: deleting the
  // last note must not leave a ghost to resurrect.
  syncDraft() {
    if (!this.source) return;
    const draft = { source: this.source, state: this.serialize() };
    // setShared re-renders every mod: write only when the picture changed.
    const cur = this.g.loadDraft();
    if (cur && JSON.stringify(cur) === JSON.stringify(draft)) return;
    this.g.saveDraft(draft);
  }

  // Closing the tab ends the pass: deliver what is unsent, then let the
  // draft go. The host gives close() a short deadline in which a newly
  // started exec can finish; a send that misses it — or a dead agent —
  // leaves the draft intact, so the next open restores the notes and the
  // next close retries. A pass with nothing to send simply clears.
  async deliver() {
    if (!this.source) return;
    if (!this.annotations.size) {
      this.g.clearDraft();
      return;
    }
    if (!this.g.agentAlive(this.source)) return; // the draft keeps the notes for the next open
    // Clear before the await: the host can tear the copy down mid-send, and
    // a clear that lands after teardown never persists — the notes would
    // resurrect and re-send on every open. On failure, put them back.
    const draft = { source: this.source, state: this.serialize() };
    this.g.clearDraft();
    try {
      await this.g.send(this.source, this.message());
    } catch {
      this.g.saveDraft(draft);
    }
  }
}
