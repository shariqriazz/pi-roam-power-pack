# Pi Roam Power Pack

A modular suite of six plugins for [Pi Roam](https://github.com/earendil-works/pi) in one package: SSRF-safe web fetching, direct Firecrawl v2 search and scraping, live collaborative task lists, structured smart compaction, media understanding, and Fusion subagent orchestration.

Every plugin is independently toggleable from Pi Roam's **Plugins** page or `pi-roam plugin off <name>`. All plugins ship as pure ESM TypeScript with zero native addons, so installing and updating never requires compiling binaries or restarting the Pi server.

## Install

Install from npm on a Pi Roam instance with `npm` available (Node/CLI installs):

```bash
pi-roam plugin install npm:pi-roam-power-pack
```

Or install directly from GitHub:

```bash
pi-roam plugin install git:https://github.com/shariqriazz/pi-roam-power-pack
```

**Pi Roam desktop app note:** the desktop app's bundled Node runtime does not ship `npm` yet, so `npm:pi-roam-power-pack` will report `"npm isn't available to this Pi"`. Use `git:https://github.com/shariqriazz/pi-roam-power-pack` (when `git` and `npm` are on your `PATH`), or clone locally, run `npm install --ignore-scripts`, and add the cloned folder path in **Plugins → Add plugin** (⌘K → **Plugins**).

## Included plugins

| Plugin | ID | What it adds | Default |
| --- | --- | --- | --- |
| [Web fetch](plugins/webfetch/README.md) | `powerpack.webfetch` | SSRF-safe HTTP/HTTPS URL fetching with DNS-pinned sockets, redirect-scoped cookies, HTML-to-Markdown conversion, and per-workspace network limits. | On |
| [Firecrawl web](plugins/firecrawl/README.md) | `powerpack.firecrawl` | Direct Firecrawl v2 web search, JS-rendered scraping, and developer docs search with encrypted `Secrets` vault key storage, server-side execution, and zero CLI dependency. | On (tools appear once a key is saved) |
| [Task list](plugins/tasks/README.md) | `powerpack.tasks` | Chord-backed collaborative task checklist with a **Tasks** session side pane, header counter, ⌘K command, race-free partial updates, and compaction-resilient context. | On |
| [Smart compaction](plugins/compaction/README.md) | `powerpack.compaction` | Verified six-section context checkpoints via Durable's `CompactionTask` hook, touched-file tracking, identifier preservation, and per-workspace compaction thresholds. | On |
| [Media understanding](plugins/media/README.md) | `powerpack.media` | Image pixel-region zoom with session view caps plus helper-model `ask-image`, `ask-video`, and `ask-audio` tools over Roam's execution environments and model providers. | On (all 4 tools start off in Settings) |
| [Fusion orchestration](plugins/fusion/README.md) | `powerpack.fusion` | Named subagent profiles, configurable model tiers (`light`, `medium`, `heavy`), opt-in Fusion delegation mode, and git worktree isolation layered over `pi.subagents`. | On (Fusion mode off in Settings) |

See [docs/PLUGINS.md](docs/PLUGINS.md) for per-plugin settings, permissions, and tool names.

## Turn individual plugins on or off

From the terminal:

```bash
pi-roam plugin off powerpack.tasks
pi-roam plugin on powerpack.tasks
```

Or toggle any plugin in Pi Roam under **Plugins**.

## Update or remove

```bash
pi-roam plugin update npm:pi-roam-power-pack
pi-roam plugin remove npm:pi-roam-power-pack
```

## Development

Requires Node `>=26.15.1`:

```bash
npm install --ignore-scripts
npm run validate
npm run pack:inspect
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for package structure and host boundaries, and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for testing and release procedures.

## License

Released under the [MIT License](LICENSE).
