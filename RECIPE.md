# Revue

A review of the changes an agent made, for a person directing agents who wants to read the diff, annotate what needs fixing, and hand the annotations back to the agent in one message. A proper hierarchical file tree instead of a flat sidebar, revdiff's keys one for one, and an "All" filter that reviews even a clean branch. Judge any addition by whether it helps them see what needs attention, hand it to an agent, check the result or merge.

## Install

1. Copy `mods/revue/` to `~/.config/herdr-app/mods/revue/`. Never overwrite an existing mod: if the name is taken, stop and ask.
2. Merge this repo's `keys.json` into `~/.config/herdr-app/keys.json`: add `"cmd-shift-r": "mod.open:revue"` under `global` and `"tab": "revue.pane"` under `mod:revue` (the window's focus traversal would otherwise eat Tab). Ask before replacing a key the person already uses. Ask before replacing a key the person already uses; **Cmd+Shift+R** is unbound in a default Herdr.
3. Run `herdr-app check ~/.config/herdr-app/mods/revue` and fix anything it reports.
4. Tell the person: **Cmd+Shift+R** (or the palette entry "Revue: review changes") opens the review of the current tab; `q` sends the annotations to that tab's agent.

Update: copy `mods/revue/` again. The installed `mod.json`'s `settings` key holds the person's changes; keep it when copying (copy the code files, not their `settings`).

## What you see

A window-kind overlay 92% of the window wide and tall (Esc belongs to the mod, so it never closes the review), drawing its own `surface` panel with a 10px radius and a hairline border. A 36px header: the branch centered, drawn like Herdr's footer (branch icon plus name, muted), and the comment icon with the annotation count on the right. Under it, a 280px file tree on the left and the diff on the right, each with a 28px sub-header: the left carries the filter switcher (Unstaged / Staged / All, keys 1/2/3 in hover tooltips, plus icon toggles `u` (untracked) and `F` (unreviewed) on the right), the right the file's icon and name plus the Wrap switcher (`w` in a hover tooltip). A 24px dynamic footer at the bottom draws clickable keycaps with labels — the editor's Enter/Esc while editing, otherwise q/Q/R plus Space's meaning in the active pane — and the file/reviewed counts on the right. Every displayed key elsewhere (popup hints, help) is a keycap too.

The tree is a real directory hierarchy: folders with ▸/▾, files plain, the comment icon and count in accent for files with annotations; a reviewed file's name reads dimmed and struck through. Saved comments read inline under their line at once; a file-level note reads at the top of the diff with a file badge. In Unstaged and Staged modes it holds only changed files; in All mode every tracked file. Paths to changed files start expanded; Enter on a folder folds it.

The diff shows the whole file (full context) with syntax highlighting from the mod's own lexer for every file type (language families plus a generic fallback); the line type rides as a faint background tint (added `ansi2`, deleted `ansi1`), no +/- glyphs and no @@ headers. Code uses the person's terminal font and size (rows 1.5x, gutters 2.8x); there is no file-name subpanel. The cursor row sits on `selected`. Two narrow line-number gutters, old and new (L toggles); the changed side's gutter gets a stronger tint and coloured numbers, the comment icon on annotated lines, and each comment reads inline right after its line or range; a folded hunk is one quiet placeholder row. The comment editor is an inline row directly under the commented line (icon, line badge, input, Enter keycap; Esc cancels the edit) — no popup over the review; the target line carries an accent tint. While editing, the diff shows a plain scrollable window around that line. Popups (`@` list, `P` picker, `i` info, `?` help, confirmations) draw on a dim scrim in `popover` with a `border` outline and close with their buttons or Enter. Esc is inert everywhere in the review.

## How it behaves

`mod.open:revue` starts an overlay copy that resolves the focused tab, its first agent and the repository (`git rev-parse --show-toplevel` in the terminal's cwd, else the space's folder). No agent: an error toast, nothing opens. Not a repository: an error toast. The overlay is the only surface; there is no tab mode.

The diff is a snapshot taken at open; the agent may keep working. `R` re-reads it, asking first when annotations exist, keeping them and the reviewed marks. Filter segments and `u` (hide/show untracked, Unstaged mode only) re-read the snapshot; `f` toggles annotated-only files; `F` hides reviewed ones; `1/2/3` pick the filter mode.

Keys match revdiff v1.15.0 defaults minus the vim letter motions (arrows only): `↓/↑`, PgDn/PgUp, Home/End, `←/→` horizontal scroll, `n/N/p` next/previous file, `]/[` hunks, `Tab` pane focus, `P` picker, `a`/Enter annotate the line, `A` the file, `@` the annotation list, `}/{` annotation navigation, `d` delete, `v/C/w/t/L/.` view toggles, `Space` reviewed (and next file in the diff), `f` annotated-only, `u` untracked, `F` unreviewed, `1/2/3` filter modes, `i` info, `?` help, `R` reload, `q`/`Q` quit. Annotating a line again replaces it; the word "hunk" in a comment expands it to the hunk range.

`q` sends one message to the source tab's first agent via `hc send` and closes; with no annotations it closes silently; if the agent is gone, an error toast and the review stays open with the annotations intact. `Q` discards after a confirmation. The message uses revdiff's headers (`## path:LINE (TYPE)`, `## path:LINE-END (TYPE)`, `## path (file-level)`), files alphabetical, annotations by line, each line entry followed by a fenced code block — language from the file's extension — holding exactly the annotated line(s) from the snapshot, then the comment text.

## Built from

`mods/revue/`: `main.js` (the View glue), `core/session.js` (state and operations, pure), `core/diff.js`, `core/tree.js`, `core/annotations.js`, `core/keys.js`, `core/settings.js`, `adapters/herdr.js` (the gateway: snapshots, delivery, launch reads), `adapters/git.js` (read-only git runner, `exec` with `on` for remote spaces), `ui/render.js` and `ui/kit.js` (elements and the design kit), `mod.json` (`place: none`, dialog overlay, palette entry), `mod.schema.json`. `keys.json` suggests **⌘⇧R**. Tests: `node --test tests/*.test.cjs` (Herdr stubbed). No packages, no helpers; git and `hc` are the only programs it runs.

## Watch out

- `mod.open` toggles: pressing the key while the overlay is open closes it.
- Virtual list renderers forbid handlers and retained state; clicks come through `on_item_click`, and the wrap mode uses `list` (measured rows) instead of `v_virtual_list`.
- `herdr-app check` runs `init` for real: the `checking()` guard stops the snapshot reads; render must work with empty state.
- The `version` in `mod.json` is bumped by the maintainer at merge time.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/revue` passes.
- `node --test tests/*.test.cjs` passes.
- Cmd+Shift+R in a tab with an agent opens the review; in a tab without one it shows the error and opens nothing.
- The tree shows the changed files as a hierarchy; All shows every tracked file on a clean branch, and any line can be annotated.
- `q` delivers the annotations to the tab's agent in the agreed format and closes; `Q` discards; the keys above do what revdiff does.
