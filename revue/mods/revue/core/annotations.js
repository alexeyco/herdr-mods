// annotations.js: the annotation store and the message format. Pure logic;
// node --test covers it. The format is Revue's own: a header per entry, with a
// fenced code context block under each line entry (docs/spec.md).

// One annotation: { file, line, endLine, type, text }. line 0 is file-level.
// The key is file+line+type, so annotating the same line again replaces it.
export class Annotations {
  constructor() {
    this.map = new Map();
    // Per-file counts, maintained on write: the tree reads one per visible
    // row per render, and a scan of every annotation per row would be O(n²).
    this.counts = new Map();
  }

  key(file, line, type) {
    return `${file}\u0000${line}\u0000${type}`;
  }

  set(annotation) {
    const key = this.key(annotation.file, annotation.line, annotation.type);
    if (!this.map.has(key)) this.counts.set(annotation.file, (this.counts.get(annotation.file) ?? 0) + 1);
    this.map.set(key, annotation);
  }

  get(file, line, type) {
    return this.map.get(this.key(file, line, type)) ?? null;
  }

  delete(file, line, type) {
    if (!this.map.delete(this.key(file, line, type))) return false;
    const n = (this.counts.get(file) ?? 0) - 1;
    if (n > 0) this.counts.set(file, n);
    else this.counts.delete(file);
    return true;
  }

  clear() {
    this.map.clear();
    this.counts.clear();
  }

  get size() {
    return this.map.size;
  }

  countFor(file) {
    return this.counts.get(file) ?? 0;
  }

  // Files alphabetical, annotations ascending by line (file-level first).
  list() {
    return [...this.map.values()].sort((a, b) =>
      a.file === b.file ? a.line - b.line : a.file.localeCompare(b.file),
    );
  }
}

// Fence language identifiers we know; anything else gets a plain block.
const LANGUAGES = new Set([
  "js", "jsx", "ts", "tsx", "mjs", "cjs", "json", "md", "markdown", "css", "scss", "html", "xml",
  "py", "go", "rs", "rb", "php", "java", "kt", "swift", "c", "h", "cpp", "hpp", "cs", "sh", "bash",
  "zsh", "fish", "ps1", "sql", "yaml", "yml", "toml", "ini", "lua", "vim", "el", "clj", "ex", "exs",
  "erl", "hs", "ml", "dart", "r", "jl", "scala", "groovy", "tf", "hcl", "dockerfile", "makefile",
]);

export function languageFor(path) {
  const name = path.split("/").pop().toLowerCase();
  if (name === "dockerfile") return "dockerfile";
  if (name === "makefile" || name === "gnumakefile") return "makefile";
  const ext = name.includes(".") ? name.split(".").pop() : "";
  return LANGUAGES.has(ext) ? ext : "";
}

// Exactly the annotated line(s), 1-based: the agent gets what was commented,
// no surrounding context.
function contextLines(content, line, endLine) {
  return content.slice(line - 1, endLine ?? line);
}

// The delivered message. `contents` maps path -> { newContent, oldContent }.
// Deleted-line annotations quote the old side; everything else the new side.
export function formatAnnotations(annotations, contents) {
  const entries = [];
  for (const a of annotations.list()) {
    // A context line's type is a space: empty parentheses carry nothing, so
    // the header omits them instead of drawing "( )".
    const type = a.type === " " ? "" : ` (${a.type})`;
    const where = a.line === 0 ? "(file-level)" : a.endLine ? `:${a.line}-${a.endLine}${type}` : `:${a.line}${type}`;
    const header = `## ${a.file}${a.line === 0 ? " " + where : where}`;
    const parts = [header];
    if (a.line > 0) {
      const file = contents.get(a.file);
      const content = file ? (a.type === "-" ? file.oldContent : file.newContent) : [];
      const lines = contextLines(content ?? [], a.line, a.endLine);
      if (lines.length) {
        const lang = languageFor(a.file);
        // A quoted line that itself opens a fence would close the block
        // early: the block's fence must outrun every backtick run that
        // starts a quoted line, so the code stays verbatim inside it.
        let run = 0;
        for (const l of lines) {
          const m = /^ {0,3}(`+)/.exec(l);
          if (m && m[1].length > run) run = m[1].length;
        }
        const fence = "`".repeat(Math.max(3, run + 1));
        parts.push(fence + lang, ...lines, fence);
      }
    }
    // Protect parsers: body lines that look like headers or fences get a
    // leading space, so the comment cannot break the message's structure.
    parts.push(...a.text.split("\n").map((l) => (/^ {0,3}(## |```)/.test(l) ? " " + l : l)));
    entries.push(parts.join("\n"));
  }
  return entries.join("\n\n");
}
