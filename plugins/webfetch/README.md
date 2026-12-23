# Web fetch

SSRF-safe HTTP and HTTPS URL fetching with HTML-to-Markdown conversion, redirect-scoped cookies, DNS-pinned connections, and per-workspace policy controls.

## What it adds

- **Web fetch** (`powerpack.webfetch.tools`, under Settings → Agent tools): toggle the `fetch` tool on or off, enable private/local addresses per workspace for local development, and configure timeout and decoded response-size limits.
- **Agent tool** (`powerpack__webfetch__tools__fetch`, behind Code Mode): retrieves one known URL as Markdown, plain text, or HTML and returns structured metadata (`finalUrl`, `status`, `contentType`, `bytes`, `truncated`).
- **Transcript tool card**: shows the fetched URL, HTTP status, format, and decoded size.

## Security model

- Only `http://` and `https://` URLs are allowed.
- Loopback, RFC1918 private networks, CGNAT, link-local/cloud metadata, and non-public IPv6 (including IPv4-mapped IPv6) ranges are blocked by default across both initial requests and every redirect hop.
- DNS is resolved before connecting and pinned on the outgoing socket to prevent DNS rebinding.
- Compressed bodies (`gzip`, `deflate`, `br`) are capped by decoded byte size.
