# Plugin catalog

Each plugin directory under `plugins/` ships its own `README.md` shown in Pi Roam's Plugins page and agent docs tools. This guide summarizes permissions, settings, and agent tool surfaces across the suite.

## Web access

### Web fetch (`powerpack.webfetch`)

- **Kind:** `powerpack.webfetch.tools` (`AgentTools`, `override: true`, seeded at Global).
- **Agent tool:** `powerpack__webfetch__tools__fetch` (Code Mode, `replay: "safe"`), plus `make`, `config`, `switch`, and `configure` while `manage` is on.
- **Settings:** toggle `fetch`, toggle `allowPrivate` per workspace (defaults to `false` to block loopback, RFC1918, CGNAT, link-local, metadata, and non-public IPv6 addresses), and cap `timeoutSeconds` (5–120 s) and `maxBytes` (64 KB–25 MB).

### Firecrawl web (`powerpack.firecrawl`)

- **Kind:** `powerpack.firecrawl.tools` (`AgentTools`, `override: true`, seeded at Global).
- **Agent tools:** `powerpack__firecrawl__tools__search`, `scrape`, and `dev_search` (Code Mode, `replay: "safe"`), offered once an API key is saved in Settings or present in `FIRECRAWL_API_KEY`.
- **Credentials:** API keys and custom/self-hosted `apiUrl` endpoints are managed via the people-only `credentials` tick (Editor), with keys stored encrypted in Pi's `Secrets` vault (changing the endpoint origin clears any saved key). Workspace overrides inherit an ancestor key on the same endpoint automatically. Includes a zero-credit **Test connection** check via `/v2/team/credit-usage`.

## Session workflow & context

### Task list (`powerpack.tasks`)

- **Kind:** `powerpack.tasks.list` (content kind, `make: editor`, `write: participant`).
- **UI:** standalone `TaskListView`, **Tasks** session side pane (`TasksPane`), live header progress badge, and ⌘K command **Open tasks**.
- **Agent tools:** direct model-only `task_list` (`callers: ["model"]`) plus kind tools (`make`, `read`, `set_status`, `set_priority`).
- **Invariants:** up to 64 unique-ID items; at least one item stays `in_progress` whenever `pending` items exist; unfinished items are automatically surfaced in the `powerpack-tasks` prompt section across compactions.

### Smart compaction (`powerpack.compaction`)

- **Kind:** `powerpack.compaction.settings` (configuration, `override: true`, seeded at Global).
- **Mechanism:** contributes `HarnessSettings.compaction` getters (`autoEnabled`, `reserveTokens`, `keepRecentTokens`, `backgroundTokens`) and a `CompactionTask` `beforeCompact` hook that summarizes older context into six verified sections (`Goal`, `Constraints & Preferences`, `Progress`, `Key Decisions`, `Next Steps`, `Critical Context`), runs a repair pass if sections or key identifiers drop, and appends deterministic touched-file metadata.
- **Custom model:** optional `ModelChoice` override picked via Roam's `<ModelPicker>` in Settings (used when loaded in the session; falls back safely to the conversation's active model, and returns `undefined` on failure so Durable falls back to its built-in retrying summarizer).

## Media & orchestration

### Media understanding (`powerpack.media`)

- **Kind:** `powerpack.media.tools` (`AgentTools`, `override: true`, seeded at Global with all four tools disabled by default).
- **Agent tools:** direct `view_image` (with optional `[x1, y1, x2, y2]` crop via `ffmpeg` on the session machine and per-conversation `maxViewsPerImage` cap), plus Code Mode `ask_image`, `ask_video`, and `ask_audio` — reading files through `ExecutionEnv` and calling helper models picked via Roam's `<ModelPicker>` (defaulting to the conversation's active model).

### Fusion orchestration (`powerpack.fusion`)

- **Kind:** `powerpack.fusion.config` (`AgentTools`, `override: true`, seeded at Global with `fusionEnabled: false`).
- **Agent tools:** `profiles`, `resolve_profile` (mapping `sidekick`, `explore`, `reviewer`, `worker`, `verifier`, `general-purpose` and `<ModelPicker>`-selected `light`/`medium`/`heavy` `ModelChoice` tiers onto `pi__subagents__tools__spawn`), and `ExecutionEnv`-backed git worktree tools (`worktree_create`, `worktree_inspect`, `worktree_apply`, `worktree_discard`) placed outside the primary checkout so parallel worktrees never dirty `git status`.
