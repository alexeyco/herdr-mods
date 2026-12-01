# Herdr Mods

Mods for [Herdr Desktop](https://herdr.dev/), the desktop app for terminals and coding agents. One folder per mod, each laid out like Herdr's home folder so it installs on its own. They are built on Herdr's mod API: they patch nothing of Herdr's shipped mods, leave Herdr's own UI alone, and take their colors from the active theme.

## The mods

| Mod | What it does |
|---|---|
| [Revue](revue/) | Review the changes an agent made, annotate what needs fixing, and hand the annotations back to the agent in one message. A hierarchical file tree, a compact keymap, and an "All" filter that reviews even a clean branch. |

## Install

Copy this into your Herdr agent, with the mod's folder:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/alexeyco/herdr-mods/tree/master/revue
```

The agent follows the mod's `RECIPE.md`. Installing one mod doesn't install the others. Each mod's README has its own use, settings and keymap.

## Repository layout

```text
revue/                 the Revue mod: mods/revue/ (the code), tests/, docs/, README.md,
                       RECIPE.md, keys.json, sync.sh, CHANGELOG.md, AGENTS.md
.github/               CI, issue and pull-request templates
AGENTS.md              repo-wide agent guidance; each mod folder has its own
CONTRIBUTING.md        setup, test commands and pull-request rules
```

## Development

Each mod uses plain `node --test` with no packages to install. From a mod folder: `./sync.sh` copies it into Herdr, `node --test tests/*.test.cjs` runs its tests, and `herdr-app check mods/<name>` loads it once and reports what's wrong. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full setup.

## Contributing

Bug reports, fixes and platform support are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and the [Code of Conduct](CODE_OF_CONDUCT.md). Report a vulnerability privately, as [SECURITY.md](SECURITY.md) says.

## License

[MIT](LICENSE).