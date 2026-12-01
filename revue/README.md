# Revue

A mod for [Herdr Desktop](https://herdr.dev/): review the changes an agent made, annotate what needs fixing, and hand the annotations back to the agent in one message. A proper hierarchical file tree instead of a flat sidebar, a compact keymap, and an "All" filter that reviews even a clean branch.

## Why it's built this way

- **On Herdr, not around it.** Revue is a separate mod loaded through Herdr's mod API: it opens in its own tab through Herdr's `tab.new` command and calls Herdr's commands. It patches nothing of Herdr's shipped mods, so a Herdr update doesn't overwrite it, and it leaves Herdr's own UI alone.
- **It looks like Herdr.** It draws with the same design kit, `ui/kit.js`: Herdr's sizes, radii, type and spacing measured from its shipped mods, as tokens and small components.
- **Settings described once.** `mod.schema.json` describes every setting: title, description, type, default and limits. The code keeps its defaults in one `DEFAULT_SETTINGS`, and a test checks that schema, `mod.json` and defaults agree. Your installed `mod.json` holds only what you changed.
- **Plain tooling.** Tests are `node --test`, with no packages to install. Git and `hc` are the only programs it runs.

The behavior contract lives in [docs/spec.md](docs/spec.md).

## Install

Copy this into your Herdr agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/alexeyco/herdr-mods/tree/master/revue
```

The agent follows the mod's `RECIPE.md`.

## Use

Press **Cmd+Shift+R** in a tab with an agent (or run **"Revue: review in a tab"** from the palette). The review opens in its own tab named Revue, bound to the agent of the space you pressed from — pressing in the revue space reviews revue, in another space reviews that one. With no agent to bind — and no remembered one either — a popup lets you pick.

- The focused pane carries an accent outline; the tree cursor stays legible (dimmer) when the diff holds focus, so you never lose which file is shown.
- The pane header reads `revue`; the repository path is the file tree's root row — muted and home-relative (`~/…`), like a file picker's root. The branch reads in the info popup (`i`); the footer's right hint shows refreshing state, counts and what a close will send.
- The tree on the left is a real directory hierarchy, resizable by dragging the divider (160–480px); the diff on the right shows the whole file, coloured by line type, and takes the remaining width.
- The left sub-header switches filters: **Unstaged** (working tree vs index, the default, keys `1/2/3`), **Staged** (index vs HEAD), **All** (every tracked file — comment on anything, even on a clean branch). Unstaged includes untracked files by default; `u` hides or shows them; `f` shows only annotated files; `F` hides reviewed ones.
- The right sub-header shows the file and switches **Wrap** (`w`); wrapped lines stay inside the column and follow the pane's actual width. Unified with full context is the only view.
- `a` annotates the line under the cursor, `A` the whole file: an inline editor row opens directly under that line (Enter saves, Esc cancels the edit); annotating a line again replaces it, submitting an emptied editor deletes it, and switching the file or the mode closes an open editor. `@` lists every annotation (↑↓ chooses, Enter or click jumps to the line and reveals it, Esc closes the list), `d` deletes one, `Space` marks a file reviewed — and advances to the next file when the diff pane is active.
- Esc closes the mod's popups (nothing is lost) and cancels the edit; at top level it is inert. While a popup or the error panel is open, no key reaches Herdr at all. Nothing in the review closes it — the tab leaves through Herdr.
- The diff is a snapshot taken at open; the agent may keep working. `R` re-reads it at once, keeping your annotations and showing a quiet "refreshing…" indicator. A failed read keeps the previous data and shows an error panel with Retry (Enter); the mode keys `1/2/3` and `u` still answer there, so an oversized diff is narrowed without leaving the panel; a file too large to read shows a placeholder instead of silent empty content.
- Closing the review tab sends all annotations to the tab's agent as one message — the host gives the close a short deadline in which the send can finish. A failed send or a dead agent keeps the notes in the draft: the next open restores them and the next close retries. With nothing to send, closing just ends the pass and clears the reviewed marks. The footer's right hint names what a close will carry.
- Unsent comments live in Herdr's shared store, so a closed tab never silently eats them: the next open restores the notes and the marks. Sending or discarding clears the notes. The bound tab is remembered separately and survives closing, so reopening always knows what to review; if nothing is remembered yet, a popup lets you pick the agent.

The message uses Revue's headers (`## path:LINE (TYPE)`; a context line carries no type suffix), each line entry followed by a fenced code block holding exactly the annotated line(s), then your comment.

The keymap is Revue's own, contracted in the spec; navigation is arrows-only, and the pane flip is **Tab** when the keys.json `mod:revue` section is installed, else `ctrl-p` — the footer reads the live keymap and shows whichever is bound. The footer is dynamic: it shows the comment editor's keys while editing, otherwise R, the pane key, a (comment) plus what Space does in the active pane (mark reviewed, or reviewed + next file in the diff); the right hint names what closing the tab will send. Not included: themes, vim-motion, editor integration, search, blame, word-diff, flush-without-quit (`O`) and review history — see [docs/spec.md](docs/spec.md) for the full contract.

## Settings

Edit the installed `~/.config/herdr-app/mods/revue/mod.json`'s `settings` key; Herdr reloads the mod at once.

| Key | Values | Default | What it decides |
|---|---|---|---|
| `filter` | `unstaged`, `staged`, `all` | `unstaged` | The filter the review starts with |

## Layout

```text
mods/revue/            the code Herdr loads: main.js (the View), core/ (pure logic),
                       adapters/ (Herdr and git), ui/ (elements and the design kit),
                       icons/, mod.json, mod.schema.json
tests/                 node --test files, with Herdr's API stubbed
docs/spec.md           the behavior contract
RECIPE.md              how to install the mod, read by the agent that installs it
keys.json              the Cmd+Shift+R and mod:revue bindings to merge at install
sync.sh                copies mods/revue/ into Herdr while you work
CHANGELOG.md           what changed, per release
```

## Development

From this folder:

```sh
./sync.sh                        # copy mods/revue/ into Herdr; it reloads the mod
node --test tests/*.test.cjs     # run the tests
herdr-app check mods/revue       # load the mod once and report what's wrong
```

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the full setup and the rules for pull requests.

## Contributing

Bug reports, fixes and platform support are welcome. Read [CONTRIBUTING.md](../CONTRIBUTING.md) first, and the [Code of Conduct](../CODE_OF_CONDUCT.md). Report a vulnerability privately, as [SECURITY.md](../SECURITY.md) says.

## License

[MIT](../LICENSE).