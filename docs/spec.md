# Revue

## Purpose

Revue lets a person review the git changes an agent made in a Herdr tab — or any tracked file on a clean branch — annotate lines or files, and hand the annotations to that tab's agent as one message when the review tab closes. The review lives in its own tab.

## Global Constraints

- Platforms: macOS, Windows, Linux. Git repositories only.
- Launch: global key `cmd-shift-r` installed via `keys.json` as `{"command": "tab.new", "args": {mod: revue, name: Revue}}`, and the palette entry "Revue: review in a tab" for the same; the tab is shown and focused at once. The keys.json `mod:revue` section binds `tab` to `revue.pane`, which flips the review's panes.
- Settings: `filter` ∈ {`unstaged`, `staged`, `all`}, default `unstaged`. The modes also answer to `1`, `2`, `3`; the unreviewed filter to `F` — Revue's additions to the keymap. Described once in `mod.schema.json`, defaults in `DEFAULT_SETTINGS`, kept in step by a test.
- The diff and file contents are a snapshot taken at open; `R` re-reads them; nothing refreshes live.
- The keymap is Revue's own: the bindings in `core/keys.js` and the scenarios below; navigation is arrows-only (no vim letter motions), and the exclusions in Out of Scope stay unbound.
- Annotations are single-line text; the marker is the mod's comment icon; annotating an already annotated line replaces the previous annotation, and submitting an emptied editor removes it.
- Context in the delivered message: exactly the annotated line(s), taken from the snapshot — no surrounding lines.
- Message entries: files in alphabetical order, annotations ascending by line; headers `## path:LINE (TYPE)`, `## path:LINE-END (TYPE)`, `## path (file-level)`; TYPE is `+` or `-`, and a context line omits the type parentheses entirely (`## path:LINE`).
- Delivery: one message to the first agent of the source tab when the review tab closes, only when annotations exist.
- UI copy and documentation in English.

## Requirements

### Launch

The system SHALL open the review of the calling space's repository, bound to that space's agent, in its own tab named Revue. The copy resolves its source at start from the shown space — the space the copy was created in, i.e. the caller's — taking that space's agent (other than the copy's own tab; with several agents, the tab this review last bound there, else the picker) and the repository at that agent pane's live cwd (the space folder only as fallback); failing that from the live draft, otherwise from the last bound source (kept apart from the draft so closing a pass never forgets the tab); with none of these it offers a picker of agents. It lives until the person closes it through Herdr.

#### Open from a tab with an agent

- **WHEN** `Cmd+Shift+R` or the palette entry runs while the focused tab has an agent and its cwd (or the space folder) is a git repository
- **THEN** a Revue tab opens against that agent and repository with the configured filter applied
- **AND** the diff snapshot is taken at that moment, even if the agent is still working

#### Nothing to bind

- **WHEN** the copy starts with no bindable agent in the shown space (none, or several with none remembered), no live draft and no remembered source
- **THEN** a popup lists the focused space's agents first, then the rest, each named by space and tab; `↑`/`↓` chooses and `Enter` or a click binds and opens it, at the agent pane's live cwd
- **AND** `Esc` dismisses the picker to the error panel, whose `Enter` retries once a source is in sight

#### Not a git repository

- **WHEN** the resolved folder is not a git repository
- **THEN** the error panel names it ("Not a git repository") and Retry answers

#### Snapshot read fails at open

- **WHEN** the source resolved but the first snapshot read fails (git missing, a remote machine unreachable, the diff over Herdr's 8 MiB output limit)
- **THEN** the pane shows an error panel naming the failure with Retry (`Enter`); it never strands the person on "Loading…"
- **AND** the tab itself closes through Herdr, never through the panel

### Filter modes

The system SHALL switch between `unstaged` (working tree vs index), `staged` (index vs HEAD), and `all` (every tracked file) without reopening the review.

#### Switch to All on a clean branch

- **WHEN** the user selects `all` on a branch with no changes
- **THEN** the tree shows every tracked file and any file or line can be annotated

#### Untracked toggle

- **WHEN** the review opens in `unstaged` mode
- **THEN** untracked files are in the tree by default, and the tree sub-header carries an eye toggle for them
- **AND** pressing `u` or clicking the toggle hides or shows them again
- **AND** in `staged` and `all` modes `u` does nothing

#### Annotated-only filter

- **WHEN** the user presses `f`
- **THEN** the tree toggles between all files of the mode and only files with annotations

### File tree

The system SHALL show a hierarchical directory tree with collapsible folders instead of a flat sidebar. A folder leads with its chevron slot; a file leads with its icon in that same column, so a nested file's icon sits under its parent folder's icon rather than a slot further right.

#### Tree content per mode

- **WHEN** the review is in `unstaged` or `staged` mode
- **THEN** the tree contains only changed files, grouped by directory
- **AND** paths to changed files are expanded on open

#### Folder navigation

- **WHEN** the user presses `Enter` on a folder
- **THEN** the folder collapses or expands
- **AND** `t` hides or shows the whole tree

#### Moving selects immediately

- **WHEN** the tree cursor moves onto a file (arrows)
- **THEN** the diff pane shows that file at once, without `Enter`
- **AND** moving onto a folder leaves the shown file unchanged
- **AND** whenever the shown file is visible in the tree, the tree cursor rests on it, so the highlight names the file in the diff

#### Resizable tree

- **WHEN** the user drags the divider between the tree and the diff
- **THEN** the tree resizes between 160px and 480px, starting at 280px, and the diff takes the rest
- **AND** the wrapped-line column follows the diff pane's actual width, including when the tree is hidden with `t`

#### Pane focus

- **WHEN** the user presses `ctrl-p` or clicks the footer's `ctrl-p` keycap
- **THEN** the active pane flips between tree and diff, and its cursor is revealed on screen
- **AND** with the keys.json `mod:revue` section installed, `Tab` arrives as the `pane` command and flips panes the same way; a bare Tab without that section stays the window's own focus traversal

### Focus indication

The system SHALL keep the tree cursor legible when the diff holds focus (a dimmer fill) and bright when the tree holds focus, and SHALL outline the focused pane with the accent colour while the unfocused pane's border matches the surface, so only the focused pane reads as active.

#### Unfocused tree cursor

- **WHEN** the diff pane holds focus
- **THEN** the tree cursor row keeps a dim fill and the diff pane carries the accent outline

### Pane header and tree root

The system SHALL name its pane `revue` and SHALL show the repository path as the file tree's root row — muted like the agent window's cwd and home-relative (`/Users/x/…`, `/home/x/…` → `~/…`), like a file picker's root. Herdr's pane header is a single bright string, so the path lives in the tree, not the header. The branch reads in the info popup; the footer's right hint carries the refreshing state, the file/reviewed counts and what a close will send.

#### Named pane and tree root

- **WHEN** the review binds a source
- **THEN** the pane header reads `revue` and the tree's root row shows `~/…` muted

### Diff view

The system SHALL render the selected file with full-file context and syntax highlighting for every file type (known language families use their keywords and comment styles, anything else a generic lexer), the line type (`+`, `-`, context) carried by a background tint, with two narrow line-number gutters (old and new, blank on the side a line does not exist); the gutter of a changed side carries a stronger tint and coloured numbers, the other stays dim. A cursor line and the comment icon mark annotated lines. Code uses the person's terminal font and size, rows at 1.5x the code size and gutters at 2.8x. Each column carries a sub-header: the left holds the filter switcher, the right the file's icon and name plus the Wrap switcher. No `+`/`-` glyphs and no `@@` hunk headers are drawn. Rows give hover feedback; horizontal scroll stops at the longest line, and either direction moves the cursor into the diff pane. The wrap column subtracts exactly the lanes and gaps the row renders — with or without line numbers — so a wrapped row is sized for what it draws and its last line is never clipped. A comment reads only on the side it names: a `+` note on new line N does not also appear after old line N. Inserting or removing a comment row keeps the cursor on the line it named.

#### Inline comments

- **WHEN** a line or range carries an annotation
- **THEN** a comment row with the comment icon and the text reads directly after the annotated line or the range's last line
- **AND** folding a hunk keeps its comments visible under the folded placeholder

#### Folded hunk

- **WHEN** a hunk is folded with `.`
- **THEN** its lines give way to one quiet placeholder row counting them, and `.` or a click on it unfolds

#### View toggles

- **WHEN** the user presses `v`, `C`, `w`, `L`, or `.`
- **THEN** the view toggles collapsed mode, compact context, line wrap, line numbers, or the hunk under the cursor, respectively

### Line annotation

The system SHALL attach a single-line annotation to any diff line — added, deleted, or context.

#### Annotate a line

- **WHEN** the user presses `a` or `Enter` on a diff line and submits text
- **THEN** the annotation is stored for that file and line, and the comment icon appears on the line
- **AND** the editor row sits directly under the commented line; `Esc` cancels the edit without storing and never closes the review
- **AND** reopening the editor on an annotated line starts prefilled; submitting it emptied deletes the annotation
- **AND** a file switch — a tree click, a filter mode change, or toggling untracked — cancels an open editor instead of stranding it off-screen

#### Hunk-range expansion

- **WHEN** the annotation text contains the whole word "hunk" (case-insensitive)
- **THEN** the annotation covers the line's whole hunk range and the header uses `LINE-END`

### File annotation

The system SHALL store a file-level annotation via `A`, delivered as `## path (file-level)`; its editor opens at the top of the diff window and the saved note reads there with a `file` badge.

#### Annotate a file

- **WHEN** the user presses `A` and submits text
- **THEN** a file-level annotation is stored for the selected file

### Annotation management

The system SHALL list, navigate, and delete annotations.

#### List and jump

- **WHEN** the user presses `@`
- **THEN** a popup lists every annotation; `↑`/`↓` chooses one and `Enter` jumps to it; a click jumps to the clicked annotation directly
- **AND** the jumped line is revealed in the diff, and the keyboard returns to the review
- **AND** the list shows at most twelve rows and scrolls inside the popup beyond that
- **AND** `Esc` closes the list — there is no Close button; the hint row names `Esc`

#### Next and previous annotation

- **WHEN** the user presses `}` or `{` with no popup open
- **THEN** the review jumps to the next/previous annotation across files and reveals its line

#### Delete

- **WHEN** the user presses `d` on an annotated line
- **THEN** that annotation is removed and its inline row disappears at once

#### Saved comments read at once

- **WHEN** a comment is saved or deleted
- **THEN** the diff rows rebuild immediately, so the inline comment row appears or disappears without reselecting the file

#### Files with comments are marked

- **WHEN** a file carries annotations
- **THEN** its tree row shows the comment icon and count in accent

### Reviewed marking

The system SHALL let the user mark a file reviewed with `Space`; a reviewed file's name reads dimmed and struck through in the tree.

#### Mark reviewed

- **WHEN** the user presses `Space` on a file
- **THEN** the file's name toggles between normal and dimmed-struck-through
- **AND** while the unreviewed filter is on, marking a file removes it from the tree at once
- **AND** with the diff pane active, `Space` also advances to the next visible file — even when the mark just hid the current one — and the tree highlight follows it, the new file revealed from its top

### Info

The system SHALL show an info popup (`i`) with mode, repository, branch, active filters, and counts (files, annotations, reviewed); it closes with its Close button, `Enter` or `Esc`.

#### Show info

- **WHEN** the user presses `i`
- **THEN** a popup shows mode, repository, branch, active filters, and counts of files, annotations, and reviewed files

### Reload

The system SHALL re-read the diff snapshot on `R`, keeping annotations and reviewed marks. A refresh keeps the previous snapshot on screen with a quiet "refreshing…" indicator; only the first open shows the full Loading state.

#### Reload with annotations

- **WHEN** `R` is pressed while annotations exist
- **THEN** a confirmation is shown first; on confirm the snapshot refreshes and annotations are kept
- **AND** `Esc` or Cancel leaves the snapshot untouched

#### Reload failures and lost files

- **WHEN** a snapshot read fails (git missing, a remote machine unreachable, the diff over Herdr's 8 MiB output limit)
- **THEN** the previous data stays, and an error panel names the failure with Retry (`Enter`); closing the tab still delivers annotations from the kept data, and the tab leaves through Herdr
- **AND** the error panel owns the keyboard and still answers the mode keys (`1`/`2`/`3`) and `u`: an oversized diff is narrowed without leaving the panel
- **AND** when an annotated file left the snapshot, a warning names the files: their annotations are kept but can no longer quote lines
- **AND** a file that cannot be read (missing, or over Herdr's 1 MiB read limit) stays in the tree with a placeholder row instead of silent empty content, and a warning names the count

#### Empty mode

- **WHEN** the current mode holds no files at all
- **THEN** the diff says "No changes in this mode" and hints at `2` (staged), `3` (all files) and `R` (reload); the tree says "No files" and hints at `1`/`2`/`3` (modes) and `F` (unreviewed)

### Hiding reviewed files

The system SHALL hide reviewed files from the tree while the unreviewed filter is on, toggled by `F` or the Unreviewed button.

#### Filter unreviewed
- **WHEN** the user presses `F` with reviewed files present
- **THEN** the tree shows only files without a reviewed mark
- **AND** pressing `F` again brings them back

### Key hints

The system SHALL draw every displayed key or combination as a keycap (raised, bordered, 18px), and the footer's actionable keycaps SHALL run their action on click. The footer is dynamic: while editing it shows Enter/Esc, otherwise R, the pane key (Tab when the keys.json `mod:revue` section is installed, else ctrl-p), a (comment) plus what Space does in the active pane (mark reviewed, or reviewed + next file in the diff); the right hint names the counts and what closing the tab will send. The pane key is read from the live keymap, so the footer never teaches an unbound key. Switcher buttons carry no keycap in their label; their key shows in a hover tooltip.

#### Footer keys
- **WHEN** the user clicks the `R` keycap in the footer
- **THEN** the snapshot re-reads, exactly as pressing `R`

### Leaving the review

The system SHALL never close the review itself: closing the tab delivers the unsent annotations and ends the pass, and the tab leaves through Herdr; no key or click inside the review dismisses it.

#### Reopening

- **WHEN** the key or palette entry runs while a review tab is already open
- **THEN** Herdr opens another tab; the copies share the one draft store (per-copy keys are known debt)

#### Esc closes popups, never the review

- **WHEN** `Esc` is pressed with one of the mod's popups open
- **THEN** the popup closes (a confirmation is cancelled, nothing is discarded or reloaded)
- **AND** with the inline editor open, `Esc` cancels only the edit
- **AND** at top level `Esc` is inert: the review keeps its surface and its keys
- **AND** while one of the mod's popups or the error panel is on screen, no key reaches Herdr at all: a stray key over a popup never closes the review tab

### Draft store

The unsent review SHALL live in the shared `revue.draft` key (`{source, state}`): a successful open records the source, every annotation write, deletion and mark rewrites it, a delivery or a discard clears it.

The last bound source SHALL live apart in `revue.source`, written on every successful open and never cleared by closing: a tab-born copy resolves from it even when the draft is gone.

A copy whose focused tab holds no agent opens against the draft's source when that agent is alive; without a live draft it shows the error panel and retries on `Enter`.

#### Draft answers a copy born away from its source

- **WHEN** a copy starts with no agent in the focused tab while the draft names a live one
- **THEN** the review opens against the draft's source with its annotations and marks restored

#### The draft dies with the review

- **WHEN** annotations are delivered or discarded
- **THEN** the draft is cleared and the next open starts empty

#### A native teardown keeps the notes

- **WHEN** Herdr closes the review tab while annotations are unsent
- **THEN** the notes and marks are already in the draft, and the next open restores them

### Delivery on close

The system SHALL deliver all annotations to the source tab's first agent when the review tab closes, within the host's short close deadline; a pass with nothing to send simply ends. There is no send or discard key.

#### Close with annotations

- **WHEN** the review tab closes with annotations present and the agent alive
- **THEN** one message in the agreed format is sent and the draft is cleared
- **AND** the draft is cleared as the send starts, so a teardown mid-send cannot resurrect the notes; a failed send puts them back for the next open

#### Close without annotations

- **WHEN** the review tab closes with no annotations
- **THEN** the draft is cleared: reviewed marks end with the pass

#### The send misses or the agent is gone

- **WHEN** the send fails, misses the close deadline, or the agent no longer exists
- **THEN** the draft keeps the notes and marks; the next open restores them and the next close retries

### Comment message format

The system SHALL format the delivered message as Revue entries with code context.

#### Line annotation entry

- **WHEN** a line annotation is delivered
- **THEN** the entry is `## path:LINE (TYPE)` (or `LINE-END`; a context line omits the parentheses), followed by a fenced code block containing exactly the annotated line(s) from the snapshot, with the language identifier matching the file's extension (plain block for unknown extensions), followed by the annotation text

#### File-level entry

- **WHEN** a file-level annotation is delivered
- **THEN** the entry is `## path (file-level)` followed by the annotation text, with no code block

### Settings

The system SHALL apply `filter` from the installed `mod.json` at open; Herdr reloads the mod when settings change.

#### Changed settings

- **WHEN** the installed `mod.json` changes `filter`
- **THEN** the next open uses the new values

## Out of Scope

- A second surface: the review is its tab only; no overlay, no dialog, no docked layout block.
- File picker (`P`): the tree, `n`/`p` and the annotation list cover navigation.
- Help popup (`?`): the footer and the popup hints teach the keys in context.
- File stepping (`n`/`N`/`p`): tree navigation, annotation jumps and the filters cover moving between files.
- Ref comparison (`base..against`) and a combined staged+unstaged mode.
- Editor integration (`e`, `Ctrl+E`) and multi-line annotations.
- Search (`/`, match navigation); `n`/`N` navigate files only.
- Blame (`B`), word-diff (`W`), themes (`T`), vim-motion preset, and the vim letter motions (`j/k/h/l/J/K`, Ctrl+d/u): arrows only.
- Flush without quit (`O`) and review history saving.
- A send or discard key (`q`/`Q`): closing the tab delivers; notes are removed per line (`d`, an emptied editor).
- `include`/`exclude`/`only` filters.
- Side-by-side (split) diff: unified with full context is the only view in v1.
- stdin input, file compare, annotations round-trip, `--description`.
- hg and jj repositories.
