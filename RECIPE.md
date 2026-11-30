# Revue

A review of the changes an agent made, for a person directing agents who wants to read the diff, annotate what needs fixing, and hand the annotations back to the agent in one message. A proper hierarchical file tree instead of a flat sidebar, a compact keymap, and an "All" filter that reviews even a clean branch. Judge any addition by whether it helps them see what needs attention, hand it to an agent, check the result or merge.

## Install

1. Copy `mods/revue/` to `~/.config/herdr-app/mods/revue/`. Never overwrite an existing mod: if the name is taken, stop and ask.
2. Merge this repo's `keys.json` into `~/.config/herdr-app/keys.json`: add `"cmd-shift-r": "mod.open:revue"` under `global`. Ask before replacing a key the person already uses; **Cmd+Shift+R** is unbound in a default Herdr. An older install may carry a `mod:revue` section with `"tab": "revue.pane"`; it is inert now (panes flip with `ctrl-p`) and may be removed.
3. Run `herdr-app check ~/.config/herdr-app/mods/revue` and fix anything it reports.
4. Tell the person: **Cmd+Shift+R** (or the palette entry "Revue: review changes") opens the review of the current tab; `q` sends the annotations to that tab's agent.

Update: copy `mods/revue/` again. The installed `mod.json`'s `settings` key holds the person's changes; keep it when copying (copy the code files, not their `settings`).

## What you see

A window-kind overlay 92% of the window wide and tall (Esc belongs to the mod, so it never closes the review), drawing its own `surface` panel with a 10px radius and a hairline border. A 36px header: the branch centered, drawn like Herdr's footer (the mod's own branch icon plus name, muted), a quiet "refreshing…" while a snapshot re-reads, and the comment icon with the annotation count on the right. Under it, a resizable file tree on the left (280px start, 160–480px range, draggable divider) and the diff on the right taking the rest, each with a 28px sub-header: the left carries the filter switcher (Unstaged / Staged / All, keys 1/2/3 in hover tooltips, plus icon toggles `u` (untracked) and `F` (unreviewed) on the right), the right the file's icon and name plus the Wrap switcher (`w` in a hover tooltip). A 24px dynamic footer at the bottom draws clickable keycaps with labels — the editor's Enter/Esc while editing, otherwise q/Q/R, ctrl-p (pane), a (comment) plus Space's meaning in the active pane — and the file/reviewed counts on the right ("sending…" while a delivery is in flight). Every displayed key elsewhere (popup hints) is a keycap too.

The tree is a real directory hierarchy: folders with ▸/▾, files plain, the comment icon and count in accent for files with annotations; a reviewed file's name reads dimmed and struck through. Saved comments read inline under their line at once; a file-level note reads at the top of the diff with a file badge. In Unstaged and Staged modes it holds only changed files; in All mode every tracked file. Paths to changed files start expanded; Enter on a folder folds it.

The diff shows the whole file (full context) with syntax highlighting from the mod's own lexer for every file type (language families plus a generic fallback); the line type rides as a faint background tint (added `ansi2`, deleted `ansi1`), no +/- glyphs and no @@ headers. Code uses the person's terminal font and size (rows 1.5x, gutters 2.8x); there is no file-name subpanel. The cursor row sits on `selected`; rows give hover feedback, and horizontal scroll stops at the longest line. Two narrow line-number gutters, old and new (L toggles); the changed side's gutter gets a stronger tint and coloured numbers, the comment icon on annotated lines, and each comment reads inline right after its line or range on the side it names; a folded hunk is one quiet placeholder row. The wrapped-line column follows the diff pane's measured width (drag the divider, or hide the tree with `t`) and subtracts exactly the lanes and gaps the row renders, with or without line numbers. The comment editor is an inline row directly under the commented line (icon, line badge, input, Enter keycap; Esc cancels the edit) — no popup over the review; the target line carries an accent tint. While editing, the diff shows a plain scrollable window around that line. Popups (`@` list, `i` info, confirmations) draw on a dim scrim in `popover` with a `border` outline; their bodies scroll inside the panel, and they close with their buttons, Enter or Esc. The annotation list chooses with ↑↓ or a click and jumps with Enter, revealing the line. A failed snapshot read shows an error panel with Retry (Enter) and Close (q) — the mode keys and `u` answer there too —; an unreadable file shows a placeholder row; an empty mode says "No changes in this mode" and hints at 2/3/R. Esc closes the mod's popups and cancels the edit; at top level it is inert, so the review is never dismissed by accident.

## How it behaves

`mod.open:revue` starts an overlay copy that resolves the focused tab, its first agent and the repository (`git rev-parse --show-toplevel` in the terminal's cwd, else the space's folder). No agent: an error toast, nothing opens. Not a repository: an error toast. The overlay is the only surface; there is no tab mode.

The diff is a snapshot taken at open; the agent may keep working. `R` re-reads it, asking first when annotations exist (Esc or Cancel backs out), keeping them and the reviewed marks; the previous snapshot stays on screen with a "refreshing…" indicator. A failed read keeps the previous data and shows the error panel; annotated files that left the snapshot are named in a warning (kept, but no longer quotable); files over Herdr's 1 MiB read limit stay in the tree with a placeholder. Filter segments and `u` (hide/show untracked, Unstaged mode only) re-read the snapshot; `f` toggles annotated-only files; `F` hides reviewed ones; `1/2/3` pick the filter mode. A read superseded by a newer reload is dropped: an old snapshot never lands over a new one.

Keys (arrows-only navigation): `↓/↑`, PgDn/PgUp (a page sized by the panel), Home/End, `←/→` horizontal scroll (either way the diff takes the cursor), `]/[` hunks, `ctrl-p` pane focus, `a`/Enter annotate the line, `A` the file, `@` the annotation list (↑↓ chooses, Enter or click jumps and reveals the line), `}/{` annotation navigation, `d` delete, `v/C/w/t/L/.` view toggles, `Space` reviewed (and next file in the diff), `f` annotated-only, `u` untracked, `F` unreviewed, `1/2/3` filter modes, `i` info, `R` reload, `q`/`Q` quit. Esc closes the mod's popups (a confirmation is cancelled) and cancels the edit; top-level Esc is inert; while a popup or the error panel is open no key reaches Herdr at all. Annotating a line again replaces it; submitting an emptied editor deletes it; a file or mode switch cancels an open editor; the word "hunk" in a comment expands it to the hunk range.

`q` sends one message to the source tab's first agent via `hc send` and closes; with no annotations `q` and `Q` close silently (nothing to confirm, nothing to send); if the agent is gone, an error toast and the review stays open with the annotations intact. While sending, the footer reads "sending…" and q/Q/R wait — a second press never sends twice. `Q` discards after a confirmation; Esc or Cancel backs out with the annotations intact. The message uses Revue's headers (`## path:LINE (TYPE)`, `## path:LINE-END (TYPE)`, `## path (file-level)`; context lines omit the type parentheses), files alphabetical, annotations by line, each line entry followed by a fenced code block — language from the file's extension — holding exactly the annotated line(s) from the snapshot, then the comment text.

## Built from

`mods/revue/`: `main.js` (the View glue), `core/session.js` (state and operations, pure), `core/diff.js`, `core/layout.js`, `core/tree.js`, `core/annotations.js`, `core/keys.js`, `core/settings.js`, `core/syntax.js`, `core/file-icons.js`, `adapters/herdr.js` (the gateway: snapshots, delivery, launch reads), `adapters/git.js` (read-only git runner, `exec` with `on` for remote spaces), `adapters/file-icons.js`, `ui/render.js` and `ui/kit.js` (elements and the design kit), `icons/` (the mod's own SVGs, including the branch icon), `mod.json` (`place: none`, window overlay, palette entry), `mod.schema.json`. `keys.json` suggests **⌘⇧R**. Tests: `node --test tests/*.test.cjs` (Herdr stubbed). No packages, no helpers; git and `hc` are the only programs it runs.

## Watch out

- `mod.open` toggles: pressing the key while the overlay is open closes it, without delivery — unsent annotations go with it.
- Virtual list renderers forbid handlers and retained state; clicks come through `on_item_click` with a stable domain key (`session.rowKey`), never a row index. Both wrap modes use one `v_virtual_list`: without wrap a single uniform height crosses the boundary, with wrap a cached per-row height array.
- `on_key_down` is wired on `div`/`h_flex`/`v_flex` and the semantic controls, not on `Input`: wrap the input and write the handler on the wrapper (see `inputEl`/`buildEditEl`).
- `herdr-app check` runs `init` for real: the `checking()` guard stops the snapshot reads; render must work with empty state. Check does not wait for async tasks or exercise popups — run the Node tests too.
- An open overlay keeps the code it was opened with: after `sync.sh`, close the review and open it again, or you are looking at the old build.
- The overlay focuses itself after the first layout (`cx.timer.after(0)`): a handle nothing tracks yet ignores `focus()`, and the mod never hears a key at all. Panes flip with `ctrl-p`, not Tab: the window's focus traversal owns Tab and takes it before any mod handler, in overlay copies alike.
- The `version` in `mod.json` is bumped by the maintainer at merge time.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/revue` passes.
- `node --test tests/*.test.cjs` passes.
- Cmd+Shift+R in a tab with an agent opens the review; in a tab without one it shows the error and opens nothing.
- The tree shows the changed files as a hierarchy; All shows every tracked file on a clean branch, and any line can be annotated.
- `q` delivers the annotations to the tab's agent in the agreed format and closes; `Q` discards; the keys above do what the spec says.
