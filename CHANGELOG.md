# Changelog

## [0.3.1]

- `powerpack.fusion`: pass `--no-verify` and `-c commit.gpgsign=false` when creating synthetic dirty-worktree baseline commits so repo hooks and GPG signing do not block worktree creation; upgrade `schema.ts` with key-order-independent `const`/`enum` equality, `allOf`, `pattern`, and schema-valued `additionalProperties`.

## [0.3.0]

- `powerpack.fusion`: support dirty-repo worktree isolation (`worktree_create` snapshots uncommitted tracked changes and non-ignored untracked files into the isolated worktree's baseline without modifying the primary checkout, so `worktree_inspect` and `worktree_apply` operate only on the child's own edits and `merge` refuses dirty snapshots cleanly); add optional `schemaJson` on `resolve_profile` plus `validate_output` for JSON Schema-validated Code Mode subagent fan-out loops.
- `powerpack.compaction`: extract commit SHAs and IPv4 addresses as protected identifiers and deterministically append any still-dropped identifiers under `### Retained identifiers` after repair.

## [0.2.1]

- `powerpack.compaction`: keep long user messages whole whenever they fit `maxUserMessageTokens` and binary-search the largest per-message cap when over budget (500-char floor) so only the longest messages shrink; resolve closing `</user-messages>` from the end so quoted tags in prose cannot hide the real block; exclude injected wrapper blocks (`<skill>`, `<paseo-system>`, `<chat-history-summary>`, `<subagent_instructions>`) from protected identifier extraction.

## [0.2.0]

- `powerpack.compaction`: carry the user's own messages verbatim across compactions in `<user-messages>` (`maxUserMessageTokens`, default `6,000`, `0` disables) with mechanical shortening, oldest-after-first dropping, deduplication, wrapper stripping, and tightened standing-instruction and epistemic prompt rules.
- `powerpack.fusion`: add `strategy: "cascade" | "delegate"` (default `"cascade"`, selectable in workspace Settings) with cache-stable lead guidance per strategy and requirement-first `reviewer` completeness checks.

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
