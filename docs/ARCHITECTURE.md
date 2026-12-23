# Architecture

`pi-roam-power-pack` is a multi-plugin Pi Roam repository (`package.json#chord.plugins = ["plugins/*"]`) targeting `@earendil-works/pi-roam` `^1.11.0`. Each folder under `plugins/` is discovered, built, reloaded, and toggled independently by Chord.

## Repository layout

```text
plugins/
  webfetch/     SSRF-safe URL fetching (server, worker, web)
  firecrawl/    Direct Firecrawl v2 API with server-side Secrets custody (server, worker, web)
  tasks/        Live collaborative task lists + side pane (server, worker, web)
  compaction/   Structured 6-section compaction hook + thresholds (server, worker, web)
  media/        Image zoom + helper-model image/video/audio analysis (server, worker, web)
  fusion/       Subagent profiles, model tiers, and git worktree isolation (server, worker, web)
shared/         Stateless helpers bundled into importing plugins (excluded from plugin discovery)
docs/           Architecture, plugin catalog, and development workflow
```

## Three-host facet model

Each plugin splits code across Pi Roam's three runtime hosts so server privileges, session workers, and browser UIs stay cleanly isolated:

```mermaid
flowchart LR
  Web["Page facet (web.tsx)<br/>Elanor UI, side panes, Settings, tool cards"] <-->|Chord holds & methods| Server["Server facet (server.ts)<br/>Chord thingValue state, Secrets vault, API proxy"]
  Worker["Worker facet (worker.ts)<br/>Durable tools, prompt sections, hooks"] <-->|Chord agent party| Server
  Worker -->|ExecutionEnv & api.models| Machine["Session machine / Model providers"]
```

- **`contract.ts` / `contract.web.ts`:** data-only schemas, thing kinds, and view/side-pane tokens shared across hosts and exported in root `package.json#exports`.
- **`server.ts`:** trusted server code owning persisted state via `plugin.thingValue(...)`, enforcing domain invariants (task promotion, URL and model validation), and holding encrypted credentials via `@earendil-works/pi-roam/v1/server/secrets`.
- **`worker.ts`:** per-session agent code declaring `thingTools` / `thingHarness` tools, dynamic prompt sections (omitted when inactive to keep idle token cost at zero), and Durable hooks (`CompactionTask`).
- **`web.tsx`:** React + Elanor views, workspace Settings panels (`AgentTools` and configuration kinds), session side panes (`SessionParts` + `sidePart`), header pills, ⌘K commands, and transcript `toolCard` renderers.

## Design principles

- **Compose with Roam built-ins instead of duplicating them:** `powerpack.fusion` layers profiles, model tiers, and git worktrees onto native `pi.subagents` rather than building a second subagent engine; `powerpack.firecrawl` uses `pi.secrets`; `powerpack.media` reads files through Durable's `ExecutionEnv` and calls models through `api.models`.
- **Zero-trust credential custody:** `powerpack.firecrawl` stores API keys in Pi's encrypted `Secrets` vault and gates both keys and custom `apiUrl` endpoints behind a people-only `credentials` tick, executing Firecrawl HTTP calls inside the server facet. Session workers and agent scripts never see or redirect API keys.
- **Race-free partial writes:** settings and list mutations (`switchTool`, `configure`, `setStatus`, `setPriority`, `addItem`) modify only the named field inside one `thingValue.update(...)` transaction so concurrent edits from people and agents never overwrite each other.
- **Zero native dependencies:** every plugin runs on pure ESM TypeScript and pure-JS dependencies (`node-html-parser`) so installs and applies never require native builds or server restarts.
- **Zero idle prompt bloat:** `powerpack.tasks` and `powerpack.fusion` omit their prompt sections (`undefined`) when inactive; `powerpack.media` starts with all four tools disabled; `powerpack.firecrawl` exposes tools only when an API key is configured.
