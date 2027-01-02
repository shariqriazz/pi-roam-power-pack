# Pi Roam Power Pack

Six independently toggleable plugins for [Pi Roam](https://github.com/earendil-works/pi) shipped as pure ESM TypeScript with zero native addons.

## Install

From npm (Node/CLI installs with `npm` available):

```bash
pi-roam plugin install npm:pi-roam-power-pack
```

Or from GitHub:

```bash
pi-roam plugin install git:https://github.com/shariqriazz/pi-roam-power-pack
```

**Desktop app note:** Pi Roam's bundled Node runtime does not ship `npm` yet, so `npm:` installs fail with `"npm isn't available to this Pi"`. Use the `git:` URL above (when `git` and `npm` are on `PATH`), or clone locally, run `npm install --ignore-scripts`, and add the folder under **Plugins → Add plugin** (⌘K → **Plugins**).

## Included plugins

| Plugin | ID | What it adds | Default |
| --- | --- | --- | --- |
| [Web fetch](plugins/webfetch/README.md) | `powerpack.webfetch` | SSRF-safe HTTP/HTTPS fetching with DNS-pinned sockets, redirect-scoped cookies, and HTML-to-Markdown conversion. | On |
| [Firecrawl web](plugins/firecrawl/README.md) | `powerpack.firecrawl` | Direct Firecrawl v2 web search, JS-rendered scraping, and developer search with encrypted vault key custody. | On (tools appear once a key is saved) |
| [Task list](plugins/tasks/README.md) | `powerpack.tasks` | Chord-backed collaborative task checklist with **Tasks** side pane, header counter, ⌘K command, and compaction resilience. | On |
| [Smart compaction](plugins/compaction/README.md) | `powerpack.compaction` | Verified six-section context checkpoints via `CompactionTask` (with background pre-compaction, retained identifiers, carried `<user-messages>`, touched-file tracking, and per-workspace thresholds). | On |
| [Media understanding](plugins/media/README.md) | `powerpack.media` | Image region zoom with view caps plus helper-model `ask-image`, `ask-video`, and `ask-audio` tools over `ExecutionEnv`. | On (all 4 tools start off) |
| [Fusion orchestration](plugins/fusion/README.md) | `powerpack.fusion` | Role profiles, model tiers (`light`, `medium`, `heavy`), opt-in Fusion mode, schema-validated Code Mode subagent helpers, and dirty-repo git worktree isolation over `pi.subagents`. | On (Fusion mode off) |

Toggle any plugin from **Plugins** in Pi Roam or via `pi-roam plugin off <id>` / `pi-roam plugin on <id>`. Update or remove with `pi-roam plugin update npm:pi-roam-power-pack` and `pi-roam plugin remove npm:pi-roam-power-pack`.

## Development

Check `package.json#engines` for the required Node version:

```bash
npm install --ignore-scripts
npm run validate
npm run pack:inspect
```

See [docs/architecture.md](docs/architecture.md) for host boundaries and design choices, and [docs/operations.md](docs/operations.md) for local Pi Roam testing and npm releases.

## License

[MIT](LICENSE)
