# Fusion orchestration

Role-based subagent profiles, configurable model tiers, opt-in Fusion delegation, and git worktree isolation layered cleanly on top of Pi Roam's native subagents (`pi.subagents`).

## What it adds

- **Fusion orchestration** (`powerpack.fusion.config`, under Settings → Agent tools): toggle Fusion mode on or off per workspace, configure `light`, `medium`, and `heavy` tier models (`provider/model-id`), and enable or disable profile and worktree tools independently.
- **Role profiles**: `sidekick`, `explore`, `reviewer`, `worker`, `verifier`, and `general-purpose`, resolved directly into spawn parameters for `pi__subagents__tools__spawn` so every delegated worker gets Pi Roam's native subagent bar, tabs, composers, and durable recovery.
- **Git worktree isolation**: `worktree_create`, `worktree_inspect`, `worktree_apply` (`patch`, `cherry-pick`, or `merge`), and `worktree_discard`, executed via `ExecutionEnv` across both local and remote SSH machines.
