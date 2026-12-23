// English UI and refusal texts for Web fetch.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { webfetchPlugin } from "./plugin.ts";

export const messages = webfetchPlugin.messages({
	en: {
		kindTitle: "Web fetch",
		tickRead: "View settings",
		tickUse: "Fetch URLs",
		tickEdit: "Edit settings",
		toolsNote: "Agents retrieve known HTTP and HTTPS URLs as Markdown, plain text, or HTML.",
		toolsHidden: "Disabled here: agents here and below get no web fetch tool.",
		toolFetch: "Fetch URL",
		toolFetchLine: "Retrieves one known URL with SSRF protection and size limits.",
		networkHeading: "Network and limits",
		allowPrivate: "Allow private and local addresses",
		allowPrivateLine:
			"Lets agents fetch localhost, RFC1918, and link-local hosts reachable from this Pi Roam server.",
		timeoutLabel: "Default timeout",
		maxBytesLabel: "Maximum response size",
		seconds: (count: number) => `${formatNumber(count)} s`,
		limitsNote: "A fetch can't exceed these limits or follow redirects onto blocked addresses.",
		cardFetching: (url: string) => `Fetching ${url}`,
		cardFetched: (url: string) => `Fetched ${url}`,
		cardFetchFallback: "Fetched a URL",
		cardFetchingFallback: "Fetching a URL",
		cardSummary: (count: number, place: "first" | "later") =>
			place === "first"
				? count === 1
					? "Fetched 1 URL"
					: `Fetched ${formatNumber(count)} URLs`
				: count === 1
					? "fetched 1 URL"
					: `fetched ${formatNumber(count)} URLs`,
	},
});
