# Changelog

All notable changes to Revue are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). The `version` in `mods/revue/mod.json` is the source of truth; a tag `v<version>` marks each release.

Contributors add a line under "Unreleased" in the same PR as the change. The maintainer moves "Unreleased" into a dated section when releasing.

## Unreleased

### Added

- Initial mod: review unstaged, staged or all tracked files in a hierarchical tree, annotate lines and files with a compact keymap, and deliver the annotations to the tab's agent on quit.
- Overlay open mode, `Cmd+Shift+R` launch, `docs/spec.md` behavior contract, `RECIPE.md` install recipe.

### Fixed

- Jumping to an annotation from the `@` list scrolls its line into view: the View's `reveal` was missing and the session dropped the jump position.
- Switching the file or the filter mode while the inline comment editor is open cancels it; the stranded invisible editor used to swallow the review keys.
- While one of the mod's popups or the error panel is open, no key reaches Herdr: a `q` over a popup could dismiss the overlay and drop the annotations.
- Wrapped rows are sized from exactly the lanes and gaps the row renders and account for hidden line numbers; a long wrapped line could be clipped.
- A snapshot read superseded by a newer reload is dropped instead of overwriting the fresh data.
- Submitting an emptied comment editor deletes the annotation instead of silently keeping the old text.

### Changed

- `Q` with no annotations closes without a confirmation.
- PageUp/PageDown move by the rows that fit the measured panel.
- Either horizontal scroll arrow moves the cursor into the diff pane.
- The footer also shows the `a` keycap; an empty tree hints at the mode and unreviewed keys.
- Snapshot warnings arrive under the "Revue" notice title; only settings problems say "Revue settings".