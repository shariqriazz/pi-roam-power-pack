# Smart compaction

Structured six-section context checkpoints with identifier verification, touched-file tracking, and per-workspace compaction thresholds built on Durable's `CompactionTask` hook.

## What it adds

- **Smart compaction** (`powerpack.compaction.settings`, under Settings): toggle structured checkpoints and automatic compaction, tune `reserveTokens`, `keepRecentTokens`, `backgroundTokens`, and `maxUserMessageTokens` (default `6,000`; `0` disables), and optionally pick a dedicated compaction model via Roam's model picker.
- **Six-section checkpoints + carried user messages**: summarizes compacted context into Goal, Constraints & Preferences, Progress, Key Decisions, Next Steps, and Critical Context, appends the user's own messages verbatim inside `<user-messages>` (mechanically shortened and budgeted outside the rewritten summary so standing instructions do not erode across compactions), collapses exact repeated messages, and preserves high-signal identifiers.
- **Verification & repair**: extracts high-signal identifiers (file paths, tickets, URLs, commit SHAs, IPv4 addresses), rejects incomplete or truncated checkpoints and runs a targeted repair pass, deterministically appends any still-dropped identifiers under `### Retained identifiers`, and falls back cleanly to Durable's built-in summarizer if required sections are still missing.
