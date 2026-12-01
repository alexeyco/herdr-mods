# Contributing to Herdr Mods

Thanks for helping. Bug reports, fixes and platform support are all welcome. Check the open [issues](https://github.com/alexeyco/herdr-mods/issues) and [pull requests](https://github.com/alexeyco/herdr-mods/pulls) first, so two people don't build the same thing.

Read the [Code of Conduct](CODE_OF_CONDUCT.md) too. It's short, and it covers AI tools.

## What belongs here

Herdr is a place to direct agents, not an editor. A feature earns its place when it helps someone **see what needs attention, hand it to an agent, check the result, or merge it**. Tools for doing the work by hand (editing files, running tests, browsing like an IDE) usually belong to the agent or to an editor instead. That's a yardstick, not a hard rule, so for anything bigger than a fix, open a feature request first and settle whether it belongs before you build it.

Each mod also has to:

- **Look like Herdr.** Draw with the mod's design kit (revue's is `revue/mods/revue/ui/kit.js`), whose sizes, radii, type and colours are measured from Herdr's own mods. A new size or colour needs a reason in the PR.
- **Stay on Herdr's mod API.** No patching Herdr's shipped mods, and no reaching into another mod's folder; mods talk through `shared()` keys.
- **Keep the tooling plain.** Tests are `node --test` with no packages. No global installs.

## Setup

You need Node.js 24 for the tests and [Herdr Desktop](https://herdr.dev/) to try your change.

- Put Herdr's `herdr.d.ts` and `gpui-kit.d.ts` beside the mod's code for editor types. They're gitignored.
- Run the mod's `./sync.sh` (for revue, `./revue/sync.sh`) to copy it into Herdr, which reloads it.
- `herdr-app check revue/mods/revue` loads the mod once and reports what's wrong.

## How a mod is laid out

One folder per mod; revue shown. Each folder is laid out like Herdr's home and installs on its own.

```text
revue/
├── mods/revue/
│   ├── main.js            the View: focus, scrolls, modals, pane lifecycle; glue only
│   ├── core/              pure logic: session.js (state and operations), diff.js, tree.js,
│   │                      annotations.js, keys.js, settings.js — no Herdr imports
│   ├── adapters/          herdr.js (the gateway), git.js (read-only git runner)
│   ├── ui/                render.js (elements), kit.js (the design kit)
│   ├── mod.json           { "$schema": "./mod.schema.json", "version", "place", "title", "palette" }
│   └── mod.schema.json    Herdr's fields, and every setting with title, description, type, default
├── tests/                 node --test files, with Herdr's API stubbed
├── docs/spec.md           the behavior contract
├── RECIPE.md              how to install the mod, for the agent that installs it
├── keys.json              the keys to merge at install
└── sync.sh                copies mods/revue/ into Herdr while you work
```

- **Settings** are described once in `mod.schema.json`, with their defaults in the code's `DEFAULT_SETTINGS`. A test checks the schema, `mod.json` and defaults against each other, and the README's settings table is kept in step.
- **Platform code stays platform-neutral.** The mod runs only `git` and `hc` through `exec`, which work the same on macOS, Linux and Windows; there is no shell seam today. If a shell command ever becomes necessary, put it behind a `shell/<platform>.js` seam and call `pick*` helpers — never `exec("sh", …)` with a platform check in a view. A label or a key that differs per platform may check `window().platform` where it's drawn.
- **Block `props`** choose what a mod draws, so one mod can fill several blocks. Give the block a `props` value for each thing it can draw, and let layouts choose. (Revue opens in its own tab instead, so it uses no block props.)

## Test

```sh
node --test revue/tests/*.test.cjs
herdr-app check revue/mods/revue
```

CI runs the Node tests on Ubuntu and macOS for every pull request, plus the PR title check. These must pass before a PR can merge. A first-time contributor's run waits for a maintainer to approve it, so run them locally too. A test that runs a real shell script on another platform should skip where that platform's tools are missing.

## Pull requests

- **One change per PR.** A fix and a feature are two PRs.
- **Fill in the [PR template](.github/PULL_REQUEST_TEMPLATE.md).** Every section, or a line saying why it doesn't apply.
- **Show it working.** A visual change needs a before and after screenshot or recording. Otherwise, the test that failed before and passes after.
- **Say where you tried it.** macOS, Windows or Linux, and whether in the running app or only in tests. "Only tests on Linux" is a fine answer; it tells the reviewer what's left.
- **Update the docs your change makes wrong:** the README, RECIPE, schema, and a line in the mod's [CHANGELOG.md](revue/CHANGELOG.md) under the version being prepared.
- **Leave `mod.json`'s `version` alone.** The maintainer bumps it at merge time.
- **Read your own diff top to bottom** before you open the PR.

PRs are squash-merged, so the PR title becomes the commit on `master`. Write the title as one line in English, first person past tense, such as `Fixed the defaults merge`, with no `type(scope):` prefix and no full stop at the end. A check on the PR tells you if the title doesn't fit. The body follows [the template](.github/PULL_REQUEST_TEMPLATE.md), as the bullet above asks. Issues, PRs and documentation are written in English.

**Stacked PRs:** if your PR builds on another open PR, say so at the top. After the lower one is squash-merged, rebase yours onto `master` with `git rebase --onto origin/master <lower-branch>`. Its commits are no longer on `master` under the same names, so a plain rebase conflicts.

## Releases

Versioning follows [semantic versioning](https://semver.org/), recorded in the mod's [CHANGELOG.md](revue/CHANGELOG.md) in [Keep a Changelog](https://keepachangelog.com/) format. The maintainer bumps `mod.json`'s `version` at merge time, then tags `v<version>`.

## Reporting bugs

Use the [bug form](https://github.com/alexeyco/herdr-mods/issues/new?template=bug.yml): your platform, Herdr's version, the mod's version, what you did, and what you expected and got. A screenshot or recording beats a paragraph.

## Security

Don't report a vulnerability in an issue. See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). By opening a pull request, you agree your contribution is licensed under the same terms.