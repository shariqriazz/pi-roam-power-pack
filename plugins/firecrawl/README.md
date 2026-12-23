# Firecrawl web

Direct Firecrawl v2 web search, JavaScript-rendered scraping, and developer index search with encrypted vault key storage and zero CLI dependency.

## What it adds

- **Firecrawl web** (`powerpack.firecrawl.tools`, under Settings → Agent tools): save your Firecrawl API key in Pi's encrypted vault, test the connection, point to a custom or self-hosted Firecrawl base URL, and switch `search`, `scrape`, and `dev-search` on or off per workspace.
- **Agent tools** (`powerpack__firecrawl__tools__search`, `scrape`, `dev_search`, behind Code Mode): offered automatically once an API key is configured in Settings (or via `FIRECRAWL_API_KEY`).
- **Server-side execution**: all HTTP requests to Firecrawl run on the server process so session workers and agent scripts never receive credentials.
- **Transcript tool cards**: summarize web searches, developer searches, and scraped pages in the conversation timeline.
