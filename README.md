# Revue

A mod for [Herdr Desktop](https://herdr.dev/): review the changes an agent made, annotate what needs fixing, and hand the annotations back to the agent in one message. A proper hierarchical file tree instead of a flat sidebar, [revdiff](https://github.com/umputun/revdiff)'s keys one for one, and an "All" filter that reviews even a clean branch.

## Why it's built this way

- **On Herdr, not around it.** Revue is a separate mod loaded through Herdr's mod API: it reads its block's `props()`, is placed by a layout, and calls Herdr's commands. It patches nothing of Herdr's shipped mods, so a Herdr update doesn't overwrite it, and it leaves Herdr's own UI alone.
- **It looks like Herdr.** It draws with the same design kit, `views/ui.js`: Herdr's sizes, radii, type and spacing measured from its shipped mods, as tokens and small components.
- **Settings described once.** `mod.schema.json` describes every setting: title, description, type, default and limits. The code keeps its defaults in one `DEFAULT_SETTINGS`, and a test checks that schema, `mod.json` and defaults agree. Your installed `mod.json` holds only what you changed.
- **Plain tooling.** Tests are `node --test`, with no packages to install. Git and `hc` are the only programs it runs.

The behavior contract lives in [docs/spec.md](docs/spec.md).

## Install

Copy this into your Herdr agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/alexeyco/revue
```

The agent follows the mod's `RECIPE.md`.

## Use

Press **Cmd+Shift+R** (or run "Revue: review changes" from the palette) in a tab with an agent. The review opens as an overlay over that tab. A tab without an agent refuses to open: the annotations would have nowhere to go.

- The tree on the left is a real directory hierarchy; the diff on the right shows the whole file, coloured by line type.
- The left sub-header switches filters: **Unstaged** (working tree vs index, the default, keys `1/2/3`), **Staged** (index vs HEAD), **All** (every tracked file — comment on anything, even on a clean branch). Unstaged includes untracked files by default; `u` hides or shows them; `f` shows only annotated files; `F` hides reviewed ones.
- The right sub-header shows the file and switches **Wrap** (`w`); wrapped lines stay inside the column. Unified with full context is the only view.
- `a` annotates the line under the cursor, `A` the whole file: an inline editor row opens directly under that line (Enter saves, Esc cancels the edit); annotating a line again replaces it. Esc is inert everywhere in the review. `@` lists every annotation, `d` deletes one, `Space` marks a file reviewed — and advances to the next file when the diff pane is active.
- The diff is a snapshot taken at open; the agent may keep working. `R` re-reads it, keeping your annotations.
- `q` sends all annotations to the tab's agent as one message and closes; `Q` discards them after a confirmation. With no annotations, `q` closes silently. The footer draws these keys as clickable keycaps.

The message uses revdiff-style headers (`## path:LINE (TYPE)`), each line entry followed by a fenced code block holding exactly the annotated line(s), then your comment.

Keys match revdiff v1.15.0 defaults minus the exclusions in the spec; navigation is arrows-only. `?` lists them all. The footer is dynamic: it shows the comment editor's keys while editing, otherwise q/Q/R plus what Space does in the active pane (mark reviewed, or reviewed + next file in the diff). Not included: themes, vim-motion, editor integration, search, blame, word-diff, flush-without-quit (`O`) and review history — see [docs/spec.md](docs/spec.md) for the full contract.

## Settings

Edit the installed `~/.config/herdr-app/mods/revue/mod.json`'s `settings` key; Herdr reloads the mod at once.

| Key | Values | Default | What it decides |
|---|---|---|---|
| `filter` | `unstaged`, `staged`, `all` | `unstaged` | The filter the review starts with |

## Repository layout

```text
mods/revue/            the code Herdr loads: main.js, mod.json, mod.schema.json, views/
tests/                 node --test files, with Herdr's API stubbed
docs/spec.md           the behavior contract
RECIPE.md              how to install the mod, read by the agent that installs it
keys.json              the Cmd+Shift+R binding to merge at install
sync.sh                copies mods/revue/ into Herdr while you work
CHANGELOG.md           what changed, per release
```

## Development

```sh
./sync.sh                        # copy mods/revue/ into Herdr; it reloads the mod
node --test tests/*.test.cjs     # run the tests
herdr-app check mods/revue       # load the mod once and report what's wrong
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full setup and the rules for pull requests.

## Contributing

Bug reports, fixes and platform support are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and the [Code of Conduct](CODE_OF_CONDUCT.md). Report a vulnerability privately, as [SECURITY.md](SECURITY.md) says.

## License

[MIT](LICENSE).
