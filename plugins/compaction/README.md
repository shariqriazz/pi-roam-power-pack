# Smart compaction

Structured six-section context checkpoints with identifier verification, touched-file tracking, and per-workspace compaction thresholds built on Durable's `CompactionTask` hook.

## What it adds

- **Smart compaction** (`powerpack.compaction.settings`, under Settings): toggle structured checkpoints and automatic compaction, tune `reserveTokens`, `keepRecentTokens`, and `backgroundTokens`, and optionally pick a dedicated compaction model via Roam's model picker.
- **Six-section checkpoints**: summarizes compacted context into Goal, Constraints & Preferences, Progress, Key Decisions, Next Steps, and Critical Context, collapsing exact repeated messages and preserving high-signal identifiers.
- **Verification & repair**: rejects incomplete or truncated checkpoints and runs a targeted repair pass; if repair still drops required sections, falls back cleanly to Durable's built-in summarizer instead of corrupting context.
