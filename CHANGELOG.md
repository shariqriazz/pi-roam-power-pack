# Changelog

## [0.1.1]

- Lower `@earendil-works/pi-roam` peer dependency from `^1.11.0` to `^1.10.0` so plugins install cleanly on Pi Roam `1.10.x` desktop app releases as well as `1.11.x`.

## [0.1.0]

Initial release of `pi-roam-power-pack` for Pi Roam `>=1.11.0`, shipping six modular plugins:

- `powerpack.webfetch` — SSRF-safe URL fetch with DNS-pinned sockets and HTML-to-Markdown conversion.
- `powerpack.firecrawl` — Direct Firecrawl v2 search, scrape, and developer search with encrypted vault key storage.
- `powerpack.tasks` — Live collaborative task list with session side pane, header badge, ⌘K command, and compaction resilience.
- `powerpack.compaction` — Structured six-section context checkpoints with identifier verification and workspace thresholds.
- `powerpack.media` — Machine-agnostic image zoom and helper-model image/video/audio tools.
- `powerpack.fusion` — Role profiles, model tiers, opt-in Fusion mode, and git worktree isolation over `pi.subagents`.
