// core/session.js: the review session — all state and every operation on it.
// Pure: no Herdr, no gpui. The gateway (adapters/herdr.js) supplies snapshots,
// file contents and delivery; tests supply a stub. The view only renders what
// the session exposes and forwards keys to its operations.
import { parseDiff, parseNameStatus, fileAsAdded, hunkRange } from "./diff.js";
import { buildTree, flattenTree } from "./tree.js";
import { Annotations, formatAnnotations } from "./annotations.js";
import { languageOf, tokenizeLine, WHOLE_FILE_LINES } from "./syntax.js";

export class ReviewSession {
  constructor(gateway) {
    this.g = gateway;
    this.source = null;
    this.branch = "";
    this.filter = "unstaged";
    this.untracked = true;
    this.annotatedOnly = false;
    this.files = new Map();
    this.order = [];
    this.tree = buildTree([]);
    this.collapsed = new Set();
    this.rows = [];
    this.diffRows = [];
    this.selected = null;
    this.treeCursor = 0;
    this.diffCursor = 0;
    this.diffX = 0;
    this.pane = "tree";
    this.annotations = new Annotations();
    this.reviewed = new Set();
    this.hideReviewed = false;
    this.pendingJump = null;
    this.loading = true;
    this.view = { collapsed: false, compact: false, wrap: false, tree: true, lineNumbers: true, hunkCollapsed: new Set() };
  }

  // ----- snapshot -----

  async open(source, filter) {
    this.source = source;
    this.filter = filter;
    await this.reload();
  }

  async reload() {
    this.loading = true;
    const snap = await this.g.snapshot(this.source, this.filter, this.untracked);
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
        const file = fileAsAdded(path, content);
        file.status = "?";
        files.set(path, file);
      }
    }
    this.files = files;
    this.view.hunkCollapsed.clear();
    this.rebuildTree();
    if (!this.selected || !files.has(this.selected)) this.selected = this.order[0] ?? null;
    if (this.selected) await this.ensureContent(this.selected);
    this.buildDiffRows();
    this.loading = false;
  }

  async ensureContent(path) {
    const file = this.files.get(path);
    if (!file?.lazy) return;
    const content = await this.g.content(this.source, path);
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
    this.order = paths.slice().sort((a, b) => a.localeCompare(b));
    this.tree = buildTree(paths);
    this.rows = flattenTree(this.tree, this.collapsed);
    this.treeCursor = Math.min(this.treeCursor, Math.max(0, this.rows.length - 1));
  }

  toggleFolder(path) {
    this.collapsed.has(path) ? this.collapsed.delete(path) : this.collapsed.add(path);
    this.rows = flattenTree(this.tree, this.collapsed);
  }

  // ----- diff rows -----

  buildDiffRows() {
    const file = this.files.get(this.selected);
    const rows = [];
    if (!file) {
      this.diffRows = rows;
      return;
    }
    // Syntax runs per row: the old and new
    // sides each keep their own open comment or string, a hunk starts afresh.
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
        try {
          const res = tokenizeLine(l.text, lang, l.type === "-" ? before : after);
          runs = res.runs;
          if (l.type === "-") before = res.state;
          else if (l.type === " ") before = after = res.state;
          else after = res.state;
        } catch {
          runs = null;
        }
      }
      return { ...l, hi, runs };
    };
    const anns = this.annotations.list().filter((a) => a.file === this.selected && a.line > 0);
    // A comment reads inline, right after the line (or the range) it names.
    const afterLine = new Map();
    for (const a of anns) {
      const at = a.endLine ?? a.line;
      if (!afterLine.has(at)) afterLine.set(at, []);
      afterLine.get(at).push(a);
    }
    const comments = (lineNo, hi) => {
      for (const a of afterLine.get(lineNo) ?? []) rows.push({ kind: "comment", text: a.text, hi });
    };
    for (const a of this.annotations.list()) if (a.line === 0 && a.file === this.selected) rows.push({ kind: "comment", text: a.text, hi: -1, file: true });
    if (!file.hunks.length) {
      (file.newContent ?? []).forEach((text, i) => {
        const c = prep({ type: " ", text, oldLine: i + 1, newLine: i + 1 }, -1);
        rows.push(this.view.split ? { kind: "pair", left: null, right: c, hi: -1 } : { kind: "line", ...c });
        comments(i + 1, -1);
      });
    } else if (this.view.collapsed) {
      const changed = new Map();
      for (const h of file.hunks) for (const l of h.lines) if (l.type !== " " && l.newLine) changed.set(l.newLine, l.type);
      (file.newContent ?? []).forEach((text, i) => {
        const c = prep({ type: changed.get(i + 1) ?? " ", text, oldLine: null, newLine: i + 1 }, -1);
        rows.push(this.view.split ? { kind: "pair", left: null, right: c, hi: -1 } : { kind: "line", ...c });
        comments(i + 1, -1);
      });
    } else {
      file.hunks.forEach((h, hi) => {
        const nums = h.lines.filter((l) => l.newLine).map((l) => l.newLine);
        if (this.view.hunkCollapsed.has(hi)) {
          rows.push({ kind: "folded", hi, count: h.lines.length });
          for (const a of anns) if (a.line >= nums[0] && a.line <= nums[nums.length - 1]) rows.push({ kind: "comment", text: a.text, hi });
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
          comments(l.type === "-" ? l.oldLine : l.newLine, hi);
        }
      });
    }
    this.diffRows = rows;
    this.diffCursor = Math.min(this.diffCursor, Math.max(0, rows.length - 1));
  }

  // The line a row stands for: itself when unified, the new side (else the
  // old) when side by side. Comments and the cursor address that line.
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

  async select(path) {
    this.selected = path;
    this.diffCursor = 0;
    this.diffX = 0;
    await this.ensureContent(path);
    this.buildDiffRows();
    this.applyPendingJump();
  }

  applyPendingJump() {
    if (!this.pendingJump || this.pendingJump.file !== this.selected) return;
    const { line } = this.pendingJump;
    this.pendingJump = null;
    const found = this.lineRows().find(({ r }) => r.newLine === line || r.oldLine === line);
    if (found) {
      this.diffCursor = found.i;
      this.pane = "diff";
    }
    return found?.i ?? null;
  }

  jumpToAnnotation(a) {
    this.pendingJump = { file: a.file, line: a.line };
    return this.select(a.file);
  }

  async stepFile(delta) {
    const i = this.order.indexOf(this.selected);
    const next = this.order[Math.min(this.order.length - 1, Math.max(0, i + delta))];
    if (next) await this.select(next);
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
      this.treeCursor = Math.min(this.rows.length - 1, Math.max(0, this.treeCursor + delta));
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

  annotate(target, text) {
    if (!text) return;
    let endLine = null;
    if (/\bhunk\b/i.test(text) && target.line > 0) {
      const range = hunkRange(this.files.get(target.file), target.line);
      if (range) endLine = range[1];
    }
    this.annotations.set({ file: target.file, line: target.line, endLine, type: target.type, text });
  }

  deleteAtCursor() {
    const r = this.cursorLine();
    if (r && this.selected) this.annotations.delete(this.selected, this.annotationLine(r), r.type);
  }

  markReviewed() {
    const target = this.pane === "tree" ? this.rows[this.treeCursor]?.node : null;
    const path = target && !target.dir ? target.path : this.selected;
    if (!path) return;
    this.reviewed.has(path) ? this.reviewed.delete(path) : this.reviewed.add(path);
    if (this.hideReviewed) this.rebuildTree();
  }

  // ----- view and filters -----

  toggleView(key) {
    if (key === "hunk") {
      const hi = this.diffRows[this.diffCursor]?.hi;
      if (hi >= 0) {
        this.view.hunkCollapsed.has(hi) ? this.view.hunkCollapsed.delete(hi) : this.view.hunkCollapsed.add(hi);
        this.buildDiffRows();
      }
      return;
    }
    this.view[key] = !this.view[key];
    if (key === "collapsed" || key === "compact") this.buildDiffRows();
  }

  scrollHorizontal(delta) {
    this.diffX = Math.max(0, this.diffX + delta);
    if (delta > 0) this.pane = "diff";
  }

  // ----- delivery -----

  pickerMatches(value) {
    const q = value.trim().toLowerCase();
    return q ? this.order.filter((p) => p.toLowerCase().includes(q)) : this.order;
  }

  message() {
    const contents = new Map([...this.files].map(([p, f]) => [p, { newContent: f.newContent ?? [], oldContent: f.oldContent ?? [] }]));
    return formatAnnotations(this.annotations, contents);
  }
}
