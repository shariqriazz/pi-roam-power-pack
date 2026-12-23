# AGENTS.md

Multi-plugin repository for Pi Roam (`pi-roam-power-pack`), published on npm as source (`type: "module"`, `"chord": { "plugins": ["plugins/*"] }`). Each directory under `plugins/` is an independently toggleable Pi Roam plugin.

## Commands

- `bun install --ignore-scripts` — install dependencies (Node `>=26.15.1` + Bun `>=1.2`).
- `bun run format` — apply Biome formatting and lint fixes.
- `bun run check` — run `tsc -p .`, `biome check --error-on-warnings .`, and `pi-roam plugin check .`.
- `bun run test` — run server and logic tests on Node under `@earendil-works/pi-roam/v1/testing/register`.
- `bun run test:page` — run page stand-ins UI tests (`plugins/*/test/*.test.tsx`) on Node.
- `bun run validate` — full check + server tests + page tests.
- `bun run pack:inspect` — preview the published npm tarball (`npm pack --dry-run`).

## Plugin boundaries and invariants

- **Plugin identity:** every plugin name uses single-word parts under `powerpack.<name>` (no dashes, no `pi.*` or `earendil.*`). `plugin.json` `version` MUST match root `package.json#version`, and `README.md` MUST open with `# <title>` matching `plugin.json#title` plus a summary paragraph.
- **Public exports:** list every `plugins/<name>/contract*.ts` in root `package.json#exports`; NEVER export `own*.ts` files.
- **Host packages:** `@earendil-works/pi-roam` stays in `peerDependencies` and `devDependencies` only — NEVER add it, React, React DOM, or Elanor to `dependencies`. Keep runtime dependencies pure JS/ESM (no native addons) so installs and updates never require a Pi restart.
- **Chord `thingValue` naming & drafts:** give each `thingValue` a short name distinct from its kind's short name (e.g. kind `"list"`, value `"state"`) to avoid duplicate Chord service registration. Inside `thingValue.update((current) => ...)`, NEVER return or retain `current` outside the callback — `current` is a live transaction draft proxy; copy plain JSON fields before returning them from a method.
- **Partial mutations:** every method that edits shared settings or lists changes only the named fields inside one transaction; never replace a whole object when partial updates are expected.
- **Credential custody:** store third-party API keys (e.g. Firecrawl) in Roam's server-only `Secrets` vault behind a people-only tick (`for: "people"`), keep endpoint URLs behind the same people-only tick, and proxy API calls server-side so workers and agents never read or redirect credentials.
- **Model selection:** store Roam's `ModelChoice` (`@earendil-works/pi-roam/v1/harness`) and render `<ModelPicker variant="rows" />` (`@earendil-works/pi-roam/v1/web/providers`) instead of raw `"provider/model-id"` strings.
- **No dynamic imports or non-erasable TS:** use top-level imports and Node strip-only TypeScript syntax (no `enum`, `namespace`, or parameter properties).

## Releases and docs

- Bump `version` in `package.json` and every `plugins/*/plugin.json`, and add a matching `## [<version>]` entry in root `CHANGELOG.md` and each changed `plugins/*/CHANGELOG.md` before publishing.
- Architecture and facet boundaries live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); plugin behavior and settings in [docs/PLUGINS.md](docs/PLUGINS.md); development and npm release workflow in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
