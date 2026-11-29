# Revue

A mod for [Herdr Desktop](https://herdr.dev/), built on Herdr's own mod API.

<!-- TODO: one-line description of what the mod does, once defined. -->

## Why it's built this way

- **On Herdr, not around it.** Revue is a separate mod loaded through Herdr's mod API: it reads its block's `props()`, is placed by a layout, and calls Herdr's commands. It patches nothing of Herdr's shipped mods, so a Herdr update doesn't overwrite it, and it leaves Herdr's own UI alone.
- **It looks like Herdr.** It draws with the same design kit, `views/ui.js`: Herdr's sizes, radii, type and spacing measured from its shipped mods, as tokens and small components.
- **Settings described once.** `mod.schema.json` describes every setting: title, description, type, default and limits. The code keeps its defaults in one `DEFAULT_SETTINGS`, and a test checks that schema, `mod.json` and defaults agree. Your installed `mod.json` holds only what you changed.
- **Plain tooling.** Tests are `node --test`, with no packages to install.

## Install

Copy this into your Herdr agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/alexeyco/revue
```

The agent follows the mod's `RECIPE.md`.

## Settings and updates

The mod keeps a `version` in `mods/revue/mod.json`. Change settings in Herdr's settings or edit the installed `~/.config/herdr-app/mods/revue/mod.json`, which your editor checks against its schema; Herdr reloads the mod at once. Updates copy the `mods/revue/` folder again and keep your settings.

## Repository layout

```text
mods/revue/            the code Herdr loads: main.js, mod.json, mod.schema.json, views/
tests/                 node --test files, with Herdr's API stubbed
RECIPE.md              how to install the mod, read by the agent that installs it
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
