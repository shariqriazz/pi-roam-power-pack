// English UI and refusal texts for Firecrawl web.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { firecrawlPlugin } from "./plugin.ts";

export const messages = firecrawlPlugin.messages({
	en: {
		kindTitle: "Firecrawl web",
		tickRead: "View settings",
		tickUse: "Run Firecrawl tools",
		tickEdit: "Edit settings",
		tickCredentials: "Manage API key and endpoint",
		toolsNote:
			"Agents search the live web, scrape JavaScript-rendered pages, and query the Firecrawl Developer Index directly via the v2 API.",
		toolsHidden: "Disabled here: agents here and below get no Firecrawl tools.",
		toolSearch: "Web search",
		toolSearchLine: "Search web, news, images, GitHub, research, and PDF sources.",
		toolScrape: "Web scrape",
		toolScrapeLine: "Extract main content from rendered or JavaScript-heavy pages.",
		toolDevSearch: "Developer search",
		toolDevSearchLine: "Search technical docs, GitHub issues, pull requests, and READMEs.",
		apiHeading: "API and credentials",
		apiUrlLabel: "API base URL",
		apiKeyLabel: "Firecrawl API key",
		apiKeyPlaceholder: "fc-…",
		keySavedVault: "Saved in encrypted vault",
		keySavedEnv: "Loaded from server FIRECRAWL_API_KEY",
		keyNotSaved: "Not set (inherits Global key on default endpoint if configured)",
		saveKey: "Save key",
		saveUrl: "Save URL",
		clearKey: "Remove key",
		testConnection: "Test connection",
		defaultLimitLabel: "Default search results",
		resultsCount: (count: number) => `${formatNumber(count)} results`,
		apiNote:
			"API keys are stored encrypted in Pi's vault and used only on the server; session workers never see them. Changing the endpoint origin clears any saved key.",
		invalidApiUrl:
			"API base URL must be a plain http:// or https:// origin/path without credentials, query, or fragment.",
		missingApiKey: "No Firecrawl API key is configured. Add one in Settings → Firecrawl web.",
		cardSearching: (query: string) => `Searching ${query}`,
		cardSearched: (query: string) => `Searched ${query}`,
		cardSearchFallback: "Searched the web",
		cardSearchingFallback: "Searching the web",
		cardScraping: (url: string) => `Scraping ${url}`,
		cardScraped: (url: string) => `Scraped ${url}`,
		cardScrapeFallback: "Scraped a page",
		cardScrapingFallback: "Scraping a page",
		cardDevSearching: (query: string) => `Searching docs for ${query}`,
		cardDevSearched: (query: string) => `Searched docs for ${query}`,
		cardDevSearchFallback: "Searched developer docs",
		cardDevSearchingFallback: "Searching developer docs",
		cardSummarySearch: (count: number, place: "first" | "later") =>
			place === "first"
				? count === 1
					? "Ran 1 web search"
					: `Ran ${formatNumber(count)} web searches`
				: count === 1
					? "ran 1 web search"
					: `ran ${formatNumber(count)} web searches`,
		cardSummaryScrape: (count: number, place: "first" | "later") =>
			place === "first"
				? count === 1
					? "Scraped 1 page"
					: `Scraped ${formatNumber(count)} pages`
				: count === 1
					? "scraped 1 page"
					: `scraped ${formatNumber(count)} pages`,
		cardSummaryDevSearch: (count: number, place: "first" | "later") =>
			place === "first"
				? count === 1
					? "Ran 1 developer search"
					: `Ran ${formatNumber(count)} developer searches`
				: count === 1
					? "ran 1 developer search"
					: `ran ${formatNumber(count)} developer searches`,
	},
});
