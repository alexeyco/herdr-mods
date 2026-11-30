// keys.js: the keymap, matching revdiff v1.15.0 default bindings minus the
// exclusions in docs/spec.md (themes, vim-motion, editor, search, blame,
// word-diff, flush, unreviewed filter, and the vim letter motions: arrows
// only). `keys` compares event.keystroke; `chars` compares event.key_char
// for shifted punctuation (@ ? { }).

export const BINDINGS = [
  { keys: ["down"], action: "down" },
  { keys: ["up"], action: "up" },
  { keys: ["pagedown"], action: "page_down" },
  { keys: ["pageup"], action: "page_up" },
  { keys: ["home"], action: "home" },
  { keys: ["end"], action: "end" },
  { keys: ["left"], action: "scroll_left" },
  { keys: ["right"], action: "scroll_right" },
  { keys: ["n"], action: "next_item" },
  { keys: ["shift-n", "p"], action: "prev_item" },
  { keys: ["shift-p"], action: "file_picker" },
  { keys: ["]"], action: "next_hunk" },
  { keys: ["["], action: "prev_hunk" },
  { keys: ["tab"], action: "toggle_pane" },
  { keys: ["a"], action: "annotate_line" },
  { keys: ["shift-a"], action: "annotate_file" },
  { chars: ["@"], action: "annotation_list" },
  { chars: ["}"], action: "next_annotation" },
  { chars: ["{"], action: "prev_annotation" },
  { keys: ["d"], action: "delete_annotation" },
  { keys: ["v"], action: "toggle_collapsed" },
  { keys: ["shift-c"], action: "toggle_compact" },
  { keys: ["w"], action: "toggle_wrap" },
  { keys: ["t"], action: "toggle_tree" },
  { keys: ["shift-l"], action: "toggle_line_numbers" },
  { keys: ["."], action: "toggle_hunk" },
  { keys: ["space"], action: "mark_reviewed" },
  { keys: ["f"], action: "filter_annotated" },
  { keys: ["u"], action: "toggle_untracked" },
  { keys: ["i"], action: "info" },
  { chars: ["?"], action: "help" },
  { keys: ["shift-r"], action: "reload" },
  { keys: ["q"], action: "quit" },
  { keys: ["shift-q"], action: "discard_quit" },
  // Revue's own additions beyond revdiff: mode keys and the unreviewed filter.
  { keys: ["1"], action: "filter_unstaged" },
  { keys: ["2"], action: "filter_staged" },
  { keys: ["3"], action: "filter_all" },
  { keys: ["shift-f"], action: "filter_reviewed" },
];

// The action a key event maps to, or null. Enter and Escape are contextual
// and handled by the view, not here.
export function resolveBinding(e) {
  const modified = e.modifiers?.cmd || e.modifiers?.ctrl || e.modifiers?.alt;
  for (const b of BINDINGS) {
    if (b.keys?.includes(e.keystroke)) return b.action;
    if (!modified && b.chars?.includes(e.key_char)) return b.action;
  }
  return null;
}
