# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

<!--
## [X.Y.Z] - YYYY-MM-DD

### Added

### Changed

### Fixed
-->

## [1.3.0] - 2027-01-02

### Added

- Live reading time for selected text in the status bar across Editing view, Reading view, rendered embeds, Properties UI, and pop-out windows, behind a toggle enabled by default (#10)
- Multiple reading speed profiles via Obsidian's declarative `Additional reading speeds` list setting, with side-by-side status bar display (or primary-only toggle), full hover tooltip breakdown, and multi-speed output in the "Selected text" modal (#23)
- Support for counting embedded Markdown notes (`![[note]]`, headings, blocks, and Markdown embeds) with cycle protection, depth/expansion limits, code-block skipping, and live invalidation when embedded files change (#6)

## [1.2.0] - 2026-12-28

### Added

- Option to exclude YAML frontmatter from reading time calculations (enabled by default, #8)
- Options to exclude Obsidian (`%%...%%`) and HTML (`<!--...-->`) comments and HTML tag markup from reading time calculations (#24)
- Automated unit test suite (`npm test`) covering formatting, settings validation, and content filters

### Changed

- Migrated settings tab to Obsidian 1.13's declarative settings API (`getSettingDefinitions`) for native settings search and inline validation (raises `minAppVersion` to `1.13.0`)
- Upgraded dependencies and build tooling to align with `obsidian-sample-plugin` (including `eslint-plugin-obsidianmd`, strict TypeScript, minified production builds, tracked `package-lock.json`, and GitHub build provenance attestation)
- Removed unused `reading-time` npm dependency in favor of the vendored mobile-safe implementation

### Fixed

- Custom "Append text" setting now applies in the Default format instead of hardcoding `"read"` (#22)
- Empty notes now respect the configured format and append text instead of hardcoding `"0 min read"`
- Reading time now calculates immediately when Obsidian's workspace layout is ready on startup
- Invalid or non-positive reading speeds are now rejected in settings and safely fall back to 200 WPM
- `version-bump.mjs` now records `minAppVersion` from `manifest.json` in `versions.json`

## [1.1.2] - 2024-08-30

### Changed

- Upgraded TypeScript, eslint, esbuild, and other dependency versions
- Automated built/lint checks on pull request
- Automated building of assets and drafting release

### Fixed

- Plugin no longer crashes on mobile
- Read time updates more reliably on file change

[unreleased]: https://github.com/avr/obsidian-reading-time/compare/1.3.0...HEAD
[1.3.0]: https://github.com/avr/obsidian-reading-time/compare/1.2.0...1.3.0
[1.2.0]: https://github.com/avr/obsidian-reading-time/compare/1.1.2...1.2.0
[1.1.2]: https://github.com/avr/obsidian-reading-time/compare/1.1.1...1.1.2
