# Revue

A mod for Herdr Desktop. `mods/revue/` is what Herdr loads; `tests/` holds the tests, `RECIPE.md` the agent-facing install steps. [CONTRIBUTING.md](CONTRIBUTING.md) holds the setup, the layout of the mod, the test commands and the rules for pull requests; they apply to agents exactly as to people. Read it before your first change.

## Judging a feature

Herdr is an agent environment, not an IDE. Keep what helps a person see what needs attention, hand it to an agent, check the result, or merge; leave hand-editing and IDE work to the agent or an editor. When adding or reworking a feature, list it as keep / cut / add with a recommendation, and let the maintainer decide before building.

## Structure

Hexagonal: the core is pure, the adapter is the only place that imports `herdr`, the ui only draws.

```text
mods/revue/
  main.js            the View: focus, scrolls, modals, overlay lifecycle; glue only
  core/session.js    the review session: all state and operations, no Herdr
  core/diff.js       unified-diff parsing and full-file contents
  core/tree.js       the hierarchical file tree
  core/annotations.js  the annotation store and the delivered message format
  core/keys.js       the revdiff keymap
  core/settings.js   defaults, enums and the merge
  adapters/herdr.js  the gateway: snapshots, contents, delivery, launch reads
  adapters/git.js    the read-only git runner
  ui/render.js       every element, as functions of session and theme
  ui/kit.js          the design kit
  mod.json           { "$schema": "./mod.schema.json", "version", "place", "title", "overlay", "palette" }
  mod.schema.json    Herdr's fields, and every setting with title, description, type, default
tests/               node --test files, with Herdr's API stubbed
RECIPE.md            how to install the mod, read by the agent that installs it
sync.sh              copies mods/revue/ into Herdr while you work
```

## Gotchas

- **Some tests glue the mod's files into one scope.** `tests/revue.test.cjs` reads the files in its `FILES` list (the `core/` modules), strips imports and exports, and runs them as one script with Herdr stubbed. A new pure file goes in that list, in import order, and top-level names must be unique across the mod. The session is tested against a stub gateway, so behavior is proved without Herdr.
- **The core stays pure.** Nothing under `core/` imports `herdr` or `gpui-kit`; `adapters/` is the only place that talks to Herdr, `ui/` only draws. A behavior change lands in `core/session.js` with a test, not in the View.
- **Platform code stays platform-neutral.** The mod runs only `git` and `hc` through `exec`, which work the same on macOS, Linux and Windows; there is no shell seam. If a shell command ever becomes necessary, put it behind a `shell/<platform>.js` seam and call `pick*` helpers, never `exec("sh", …)` with a platform check in a view.
- **Settings live in three places that a test keeps in step:** `mod.schema.json`, the code's `DEFAULT_SETTINGS`, and the README's settings table.
- **RECIPE.md is read by the agent that installs the mod.** When a change alters what's installed (files, keys, layout blocks), update the RECIPE in the same commit.
- **A README is documentation.** `README.md` describes the mod for people: install, use, settings, update. When a change alters any of that, update the README in the same commit.
- **CI job names are required checks.** `master` requires the jobs in `.github/workflows/tests.yml` and `pr-title.yml` by name. Renaming or adding a job means updating the branch protection in Settings → Rules in the same PR; a renamed job otherwise blocks every PR.
- **The `version` in `mods/revue/mod.json` is bumped by the maintainer at merge time**, and every user-visible change gets a line in `CHANGELOG.md` under the unreleased version.

## Writing

All documentation is written in English: README, RECIPE, CHANGELOG, issues, PRs and comments. Use plain words and short sentences. One line per paragraph or list item in Markdown, never hard-wrapped. A PR body follows [the template](.github/PULL_REQUEST_TEMPLATE.md): Summary, Evidence, Merge Danger, AI usage.

Commit messages are a single subject line with no body, in English, first person past tense: `Added config`, `Fixed the defaults merge`. No `type(scope):` prefixes, no full stop at the end. PRs are squash-merged, so the PR title is the commit message and follows the same rule.
