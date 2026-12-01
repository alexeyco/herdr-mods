# Herdr Mods

Mods for [Herdr Desktop](https://herdr.dev/), one folder per mod so a single repo can hold several without reaching into each other. Each mod folder (`revue/` today) is laid out like Herdr's home: `mods/<name>/` (the code), `tests/`, a `README.md` for people, a `RECIPE.md` for the agent that installs it, `keys.json`, `sync.sh`, and its own `AGENTS.md` with the mod's architecture and gotchas. [CONTRIBUTING.md](CONTRIBUTING.md) holds the setup, the test commands and the rules for pull requests; they apply to agents exactly as to people. Read it, and the mod's own AGENTS.md, before your first change.

## Judging a feature

Herdr is an agent environment, not an IDE. Keep what helps a person see what needs attention, hand it to an agent, check the result, or merge; leave hand-editing and IDE work to the agent or an editor. When adding or reworking a feature, list it as keep / cut / add with a recommendation, and let the maintainer decide before building.

## Gotchas

- **CI job names are required checks.** `master` requires the jobs in `.github/workflows/tests.yml` and `pr-title.yml` by name. Renaming or adding a job means updating the branch protection in Settings → Rules in the same PR; a renamed job otherwise blocks every PR.
- **One folder per mod.** Nothing reaches into another mod's folder; mods talk through `shared()` keys. A new mod copies the shape of an existing one and keeps its own `mods/<name>/`, tests, README and RECIPE.

## Writing

All documentation is written in English: README, RECIPE, CHANGELOG, issues, PRs and comments. Use plain words and short sentences. One line per paragraph or list item in Markdown, never hard-wrapped. A PR body follows [the template](.github/PULL_REQUEST_TEMPLATE.md): Summary, Evidence, Merge Danger, AI usage.

Commit messages are a single subject line with no body, in English, first person past tense: `Added config`, `Fixed the defaults merge`. No `type(scope):` prefixes, no full stop at the end. PRs are squash-merged, so the PR title is the commit message and follows the same rule.