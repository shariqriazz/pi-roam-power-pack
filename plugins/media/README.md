# Media understanding

Optional image region zoom with per-session view caps, plus helper-model tools for image, video, and audio analysis routed through Roam's configured model providers and execution environments.

## What it adds

- **Media understanding** (`powerpack.media.tools`, under Settings → Agent tools): every tool starts off by default; turn on `view-image`, `ask-image`, `ask-video`, or `ask-audio` individually and pick helper models via Roam's model picker plus size and view limits (video and audio require a Google Gemini model).
- **Machine-agnostic**: reads media directly from the conversation's active machine (`ExecutionEnv`), so it works across local devices and remote SSH/Radius machines without copying files manually.
- **Zero context bloat for helper queries**: `ask-image`, `ask-video`, and `ask-audio` send media to the configured helper model and return only text to the main conversation.
