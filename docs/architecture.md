# Architecture

`pi-roam-power-pack` is a multi-plugin Pi Roam package (`package.json#chord.plugins = ["plugins/*"]`). Chord discovers, builds, reloads, and toggles each directory under `plugins/` independently; `shared/` holds stateless helpers bundled into importing plugins and excluded from plugin discovery.

## Three-host facet model

Each plugin splits code across Pi Roam's three runtime hosts so server privileges, per-session workers, and browser UIs stay isolated:

```mermaid
flowchart LR
  Web["Page facet (web.tsx)<br/>Elanor UI, Settings, side panes, tool cards"] <-->|Chord holds & methods| Server["Server facet (server.ts)<br/>Chord thingValue state, Secrets vault, API proxy"]
  Worker["Worker facet (worker.ts)<br/>Durable tools, prompt sections, hooks"] <-->|Chord agent party| Server
  Worker -->|ExecutionEnv & api.models| Machine["Session machine / Model providers"]
```

- `contract.ts` / `contract.web.ts`: data-only schemas, thing kinds, and view/side-pane tokens shared across hosts and listed in `package.json#exports`.
- `server.ts`: trusted server state via `plugin.thingValue(...)`, domain invariants (task auto-promotion, URL validation), and encrypted credentials via `@earendil-works/pi-roam/v1/server/secrets`.
- `worker.ts`: per-session `thingTools` / `thingHarness` tools, dynamic prompt sections, and Durable hooks (`CompactionTask`).
- `web.tsx`: React + Elanor views, workspace Settings panels, session side panes (`SessionParts` + `sidePart`), header pills, ⌘K commands, and transcript `toolCard` renderers.

## Settled design choices

- **Compose with Roam built-ins:** `powerpack.fusion` layers profiles, model tiers, and git worktrees onto native `pi.subagents`; `powerpack.firecrawl` uses `pi.secrets`; `powerpack.media` reads files through Durable's `ExecutionEnv` and calls models via `api.models`.
- **Zero-trust server-side credential custody:** `powerpack.firecrawl` keeps API keys in Pi's encrypted `Secrets` vault and gates both keys and custom `apiUrl` values behind a people-only `credentials` tick. Changing the endpoint origin clears any saved key, `FIRECRAWL_API_KEY` applies only to the default endpoint, redirects are disabled on authenticated requests, and workspace overrides inherit ancestor keys only on matching `apiUrl`s.
- **Race-free partial writes:** settings and task mutations edit only the named fields inside a single `thingValue.update(...)` transaction so concurrent edits from people and agents do not clobber each other.
- **Zero native dependencies:** plugins ship as strip-only ESM TypeScript with pure-JS runtime dependencies (`node-html-parser`) so installs and `pi-roam apply` reloads never require native builds or server restarts.
- **Zero idle prompt cost:** `powerpack.tasks` and `powerpack.fusion` return `undefined` from prompt sections when inactive; `powerpack.media` starts with all four tools disabled; `powerpack.firecrawl` exposes tools only when an API key is available.
- **Safe compaction fallback:** `powerpack.compaction` returns `undefined` (never `{ kind: "decline" }`) when checkpoint generation or repair fails so Durable falls back to its built-in retrying summarizer.
