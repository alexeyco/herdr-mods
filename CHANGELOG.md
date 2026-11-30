# Changelog

All notable changes to Revue are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The `version` in `mods/revue/mod.json` is the source of truth; a tag `v<version>` marks each release.

Contributors add a line under "Unreleased" in the same PR as the change. The maintainer moves "Unreleased" into a dated section when releasing.

## Unreleased

### Added

- Initial mod: review unstaged, staged or all tracked files in a hierarchical tree, annotate lines and files with a compact keymap, and hand the annotations to the tab's agent as one message when the review tab closes.
- The review lives in its own tab, opened with **Cmd+Shift+R** or the palette entry "Revue: review in a tab"; it never closes on its own. Closing the tab delivers the unsent annotations (best effort within the host's close deadline) and ends the pass; a failed send or a dead agent keeps them in Herdr's shared `revue.draft` store, which the next open restores and the next close retries. With nothing to send, closing clears the draft and the reviewed marks. The bound tab is remembered separately in `revue.source` and survives closing, so a reopen never strands; with nothing remembered a popup picks the agent.
- Full-context unified diff with the mod's own syntax lexer for every file type, two line-number gutters whose tint spans the whole wrapped row, wrap that follows the pane's measured width and breaks lines by character column (one algorithm owns both the row height and the drawn lines), compact and collapsed views, hunk folding, and inline comments under their line.
- Annotation tools: line and file notes, an `@` list that jumps and reveals the line, `}`/`{` navigation, per-line delete, an emptied editor deletes, reviewed marks with an unreviewed filter, and annotated-only filtering.
- Keyboard-first: arrows-only navigation, `ctrl-p` and (via the keys.json `mod:revue` section) `Tab` flip tree and diff; the footer teaches the live keys — its pane keycap reads the keymap, so it shows Tab or ctrl-p whichever is bound — and names what a close will send; popups and the error panel keep every key from reaching Herdr.
- `docs/spec.md` behavior contract, `RECIPE.md` install recipe, and a `node --test` suite with Herdr stubbed.