# Changelog

## [0.3.1]

- Bypass `pre-commit` hooks and GPG signing (`--no-verify`, `-c commit.gpgsign=false`) on synthetic dirty-worktree baseline commits.
- Upgrade `schema.ts` with key-order-independent `const`/`enum` equality, `allOf`, `pattern`, and schema-valued `additionalProperties`.

## [0.3.0]

- Support dirty-repo worktree isolation: `worktree_create` snapshots uncommitted tracked changes and non-ignored untracked files into a baseline commit inside the isolated worktree without modifying the primary checkout, and `worktree_inspect` / `worktree_apply` measure only child changes relative to that baseline.
- Add optional `schemaJson` parameter on `resolve_profile` and a new `validate_output` Code Mode tool for JSON Schema-checked subagent fan-out and repair loops.

## [0.2.1]

- Version bump to match workspace release.

## [0.2.0]

- Add `strategy: "cascade" | "delegate"` (default `"cascade"`, configurable in workspace Settings) with cache-stable lead guidance per strategy.
- Sharpen `reviewer` profile instructions to trace every explicit requirement first and end with `Not verified:`.

## [0.1.1]

- Compatible with Pi Roam `^1.10.0`.

## [0.1.0]

Initial release of Fusion orchestration for Pi Roam.
