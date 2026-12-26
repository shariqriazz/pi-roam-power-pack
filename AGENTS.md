# AGENTS.md

Multi-plugin repository for Pi Roam (`pi-roam-power-pack`), published on npm as ESM source (`package.json#chord.plugins = ["plugins/*"]`). Each folder in `plugins/` is an independently toggleable plugin; `shared/` holds cross-plugin helpers bundled into importing plugins.

## Commands

- `npm install --ignore-scripts` — install deps (Node version in `package.json#engines`, npm `>=11`).
- `npm run format` — apply Biome formatting and lint fixes.
- `npm run check` — `tsc -p .`, `biome check --error-on-warnings .`, and `pi-roam plugin check .`.
- `npm test` — server and logic tests under `@earendil-works/pi-roam/v1/testing/register`.
- `npm run test:page` — page stand-in UI tests (`plugins/*/test/*.test.tsx`).
- `npm run validate` — full check + server tests + page tests (also run by `prepublishOnly`).
- `npm run pack:inspect` — preview published tarball (`npm pack --dry-run`).

## Plugin boundaries and invariants

- **Plugin identity:** plugin IDs use single-word parts under `powerpack.<name>` (no dashes, no `pi.*` or `earendil.*`). Every `plugins/*/plugin.json#version` MUST match root `package.json#version`, and every `plugins/*/README.md` MUST open with `# <title>` matching `plugin.json#title` plus a summary paragraph.
- **Public exports:** list every `plugins/<name>/contract*.ts` in root `package.json#exports`; NEVER export `own*.ts`.
- **Host & runtime deps:** `@earendil-works/pi-roam` stays in `peerDependencies` and `devDependencies` only — NEVER add it, React, React DOM, or Elanor to `dependencies`. Keep runtime dependencies pure JS/ESM (no native addons).
- **Chord `thingValue` naming & drafts:** give each `thingValue` a short name distinct from its kind's short name (e.g. kind `"list"`, value `"state"`) to avoid duplicate Chord service registration. Inside `thingValue.update((current) => ...)`, NEVER return or retain `current` (or its nested proxies) outside the callback — copy plain JSON fields first (see `shared/model.ts`).
- **Partial mutations:** settings and list methods update only named fields inside one transaction; never overwrite unrelated fields.
- **Credential custody:** keep third-party API keys in Roam's server-only `Secrets` vault and endpoint URLs behind a people-only tick (`for: "people"`), and proxy calls server-side so workers never see or redirect keys.
- **Model selection:** store Roam's `ModelChoice` (`@earendil-works/pi-roam/v1/harness`) and render `<ModelPicker variant="rows" />` instead of raw `"provider/model-id"` strings.
- **Strip-only TypeScript:** use top-level imports only (no dynamic `import()`) and erasable TS syntax (no `enum`, `namespace`, or parameter properties).
- **Releases:** keep `package.json#version` and all `plugins/*/plugin.json#version` in sync, and add `## [<version>]` entries in root `CHANGELOG.md` and each changed `plugins/*/CHANGELOG.md`.

## Module map

- `plugins/<name>/{contract*.ts,server.ts,worker.ts,web.tsx}` — per-host facets (see each plugin's `README.md` for tools and defaults).
- `shared/{card,model,switch-guard,switches,text}.ts` — stateless cross-plugin helpers (transcript cards, `ModelChoice` cloning/keys, held-ref guards, switch ordering, text framing).

## Docs

- [docs/architecture.md](docs/architecture.md) — three-host facet boundaries and settled design choices.
- [docs/operations.md](docs/operations.md) — local Pi Roam reload, adding plugins, and npm OIDC releases.
- Keep `README.md`, `AGENTS.md`, `docs/`, and touched `plugins/*/README.md` files accurate in the same change whenever commands, contracts, invariants, or operations change, and prune obsolete lines.
