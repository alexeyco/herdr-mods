// keys.js: the review keymap; the exclusions live in docs/spec.md.
// `keys` compares event.keystroke; `chars` compares event.key_char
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
  { keys: ["]"], action: "next_hunk" },
  { keys: ["["], action: "prev_hunk" },
  { keys: ["ctrl-p"], action: "toggle_pane" },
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
  { keys: ["shift-r"], action: "reload" },
  { keys: ["q"], action: "quit" },
  { keys: ["shift-q"], action: "discard_quit" },
  // Mode keys and the unreviewed filter.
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
