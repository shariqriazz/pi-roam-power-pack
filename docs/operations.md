# Operations

## Local testing against Pi Roam

Install this checkout as a plugin source in a running Pi Roam instance:

```bash
pi-roam plugin install /path/to/pi-roam-power-pack --yes
```

After editing plugin files, reload without restarting the server:

```bash
pi-roam apply
```

## Adding a plugin

1. Create `plugins/<name>/` with single-word plugin ID `powerpack.<name>` in `plugin.json` and `plugin.ts`, matching root `package.json#version`.
2. Export every `plugins/<name>/contract*.ts` in root `package.json#exports` (never `own*.ts`).
3. Add `README.md` (opening with `# <title>` matching `plugin.json#title` plus a summary paragraph), `CHANGELOG.md` (with `## [<version>]`), and tests under `plugins/<name>/test/`.
4. Run `npm run validate` and confirm `pi-roam plugin check .` reports zero findings.

## Publishing to npm

`.github/workflows/publish.yml` validates and publishes to npm with OIDC provenance on pushes to `main` whenever `package.json#version` is not yet published.

Release checklist:

1. Bump `version` in `package.json` and every `plugins/*/plugin.json` to the same semver version.
2. Add a matching `## [<version>]` section in root `CHANGELOG.md` and each changed `plugins/*/CHANGELOG.md`.
3. Run `npm run validate && npm run pack:inspect` to verify checks, tests, and tarball contents.
4. Push to `main`.

### npm Trusted Publishing (OIDC)

Configure once on npmjs.com under `pi-roam-power-pack` → **Settings** → **Trusted Publisher** → **GitHub Actions**:

- Owner: `shariqriazz`
- Repository: `pi-roam-power-pack`
- Workflow filename: `publish.yml`
