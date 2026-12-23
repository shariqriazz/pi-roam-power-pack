# Development and releases

## Prerequisites

- Node.js `>=26.15.1` (required by `@earendil-works/pi-roam` CLI and `node:test` harnesses)
- Bun `>=1.2` (dependency install and script runner)

## Setup and daily loop

```bash
bun install --ignore-scripts
bun run format
bun run check
bun run test
bun run test:page
```

- `bun run check` runs TypeScript (`tsc -p .` extending `@earendil-works/pi-roam/tsconfig.plugin.json`), Biome (`biome check --error-on-warnings .` extending `@earendil-works/pi-roam/biome.plugin.json`), and `pi-roam plugin check .`.
- `bun run test` runs server and logic tests on Node under `@earendil-works/pi-roam/v1/testing/register` (`kindServer`, pure helpers, HTTP client, and git worktree tests).
- `bun run test:page` runs page stand-ins UI tests (`plugins/*/test/*.test.tsx`) on Node under `@earendil-works/pi-roam/v1/testing/page`.
- `bun run validate` runs all three gates in sequence.

## Testing against a local Pi Roam instance

Add this repository folder as a plugin source in a running Pi:

```bash
pi-roam plugin install /path/to/pi-roam-power-pack --yes
```

After editing plugin files, apply changes without restarting the server:

```bash
pi-roam apply
```

## Adding or updating a plugin

1. Create `plugins/<name>/` with a single-word plugin id `powerpack.<name>` in `plugin.json` and `plugin.ts`.
2. Export every `plugins/<name>/contract*.ts` in root `package.json#exports` (never `own*.ts`).
3. Include `README.md` (starting with `# <title>` matching `plugin.json#title`), `CHANGELOG.md` (with `## [<version>]`), and tests under `plugins/<name>/test/`.
4. Run `npm run validate` and verify `pi-roam plugin check .` reports zero findings.

## Releasing to npm

1. Bump `version` in root `package.json` and every `plugins/*/plugin.json` to the same semver version.
2. Add a `## [<version>]` section to root `CHANGELOG.md` and each updated `plugins/*/CHANGELOG.md`.
3. Run `bun run validate && bun run pack:inspect` to verify tests and tarball contents.
4. Push to `main`. The GitHub Actions publish workflow (`.github/workflows/publish.yml`) validates the repository and publishes to npm with OIDC provenance whenever the version in `package.json` is not yet published.

To configure npm Trusted Publishing (OIDC) on npmjs.com: open package settings for `pi-roam-power-pack` → **Trusted Publisher** → select **GitHub Actions**, enter owner `shariqriazz`, repository `pi-roam-power-pack`, workflow filename `publish.yml`, and save.
