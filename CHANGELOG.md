# Changelog

All notable changes to Revue are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The `version` in `mods/revue/mod.json` is the source of truth; a tag `v<version>` marks each release.

Contributors add a line under "Unreleased" in the same PR as the change. The maintainer moves "Unreleased" into a dated section when releasing.

## Unreleased

### Added

- Initial mod: review unstaged, staged or all tracked files in a hierarchical tree, annotate lines and files with a compact keymap, and deliver the annotations to the tab's agent on quit.
- Overlay open mode, `Cmd+Shift+R` launch, `docs/spec.md` behavior contract, `RECIPE.md` install recipe.