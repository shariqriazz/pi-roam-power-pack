// Pure HTTP client for the Firecrawl v2 REST API (zero CLI dependency).

import { truncateText } from "../../shared/text.ts";
import type {
	DevSearchArgs,
	DevSearchHit,
	DevSearchReply,
	ScrapeArgs,
	ScrapeReply,
	SearchArgs,
	SearchHit,
	SearchReply,
} from "./contract.ts";

const MAX_SCRAPE_CHARS = 80_000;
const MAX_SCRAPE_LINKS = 200;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 45_000;

export type FirecrawlClientOptions = {
	readonly apiUrl: string;
	readonly apiKey: string;
	readonly fetchImpl?: typeof fetch;
};

function normalizeBaseUrl(raw: string): string {
	return raw.trim().replace(/\/+$/, "");
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function readString(obj: Record<string, unknown>, key: string): string | undefined {
	const value = obj[key];
	return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
	const body = response.body;
	if (body === null) return "";
	const reader = body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (total + value.byteLength > maxBytes) {
				await reader.cancel();
				throw new Error(`firecrawl: response exceeded ${maxBytes} byte limit`);
			}
			chunks.push(value);
			total += value.byteLength;
		}
	} finally {
		reader.releaseLock();
	}
	return Buffer.concat(chunks).toString("utf8");
}

async function requestJson(
	options: FirecrawlClientOptions,
	method: "GET" | "POST",
	path: string,
	body: Record<string, unknown> | undefined,
	signal: AbortSignal | undefined,
): Promise<{ readonly status: number; readonly record: Record<string, unknown> }> {
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
	const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
	const doFetch = options.fetchImpl ?? fetch;
	const url = `${normalizeBaseUrl(options.apiUrl)}${path}`;
	const response = await doFetch(url, {
		method,
		// Never follow redirects on authenticated calls so Bearer keys cannot leak to another host.
		redirect: "error",
		headers: {
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
			Accept: "application/json",
			Authorization: `Bearer ${options.apiKey}`,
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		signal: combined,
	});
	const text = await readBoundedText(response, MAX_RESPONSE_BYTES);
	let parsed: unknown;
	try {
		parsed = text.trim() === "" ? undefined : JSON.parse(text);
	} catch {
		if (!response.ok) throw new Error(`firecrawl: HTTP ${response.status}`);
		throw new Error("firecrawl: endpoint did not return valid JSON");
	}
	const record = asRecord(parsed);
	if (record === undefined) {
		if (!response.ok) throw new Error(`firecrawl: HTTP ${response.status}`);
		throw new Error("firecrawl: endpoint returned unexpected non-object JSON");
	}
	if (!response.ok) {
		const errText = readString(record, "error") ?? readString(record, "message") ?? `HTTP ${response.status}`;
		throw new Error(`firecrawl: ${errText}`);
	}
	if (record.success === false) {
		const errText = readString(record, "error") ?? readString(record, "message") ?? "request failed";
		throw new Error(`firecrawl: ${errText}`);
	}
	return { status: response.status, record };
}

/** Checks Firecrawl credentials using the zero-credit `/v2/team/credit-usage` endpoint. */
export async function firecrawlCheckConnection(
	options: FirecrawlClientOptions,
	signal: AbortSignal | undefined,
): Promise<string> {
	const { record } = await requestJson(options, "GET", "/v2/team/credit-usage", undefined, signal);
	const data = asRecord(record.data);
	const remaining = typeof data?.remainingCredits === "number" ? data.remainingCredits : undefined;
	if (record.success !== true && data === undefined) {
		throw new Error("firecrawl: unexpected response from credit-usage endpoint");
	}
	return remaining === undefined
		? "Connection verified."
		: `Connection verified (${remaining.toLocaleString("en-US")} credits remaining).`;
}

/** Runs a Firecrawl v2 `/v2/search` query across requested sources and categories. */
export async function firecrawlSearch(
	options: FirecrawlClientOptions,
	args: SearchArgs,
	defaultLimit: number,
	signal: AbortSignal | undefined,
): Promise<SearchReply> {
	const limit = args.limit ?? defaultLimit;
	const payload: Record<string, unknown> = {
		query: args.query,
		limit,
		...(args.sources === undefined || args.sources.length === 0 ? {} : { sources: args.sources }),
		...(args.categories === undefined || args.categories.length === 0 ? {} : { categories: args.categories }),
		...(args.tbs === undefined ? {} : { tbs: args.tbs }),
		...(args.location === undefined ? {} : { location: args.location }),
		...(args.country === undefined ? {} : { country: args.country }),
		...(args.scrape === true ? { scrapeOptions: { formats: ["markdown"], onlyMainContent: true } } : {}),
	};

	const { record: raw } = await requestJson(options, "POST", "/v2/search", payload, signal);
	const data = raw.data;
	const hits: SearchHit[] = [];

	const pushItems = (items: unknown, source: string) => {
		if (!Array.isArray(items)) return;
		for (const item of items) {
			const rec = asRecord(item);
			if (rec === undefined) continue;
			const url = readString(rec, "url") ?? readString(rec, "imageUrl");
			if (url === undefined) continue;
			const title = readString(rec, "title") ?? url;
			const description = readString(rec, "description") ?? readString(rec, "snippet");
			const md = readString(rec, "markdown");
			const boundedMd = md === undefined ? undefined : truncateText(md, 12_000).text;
			hits.push({
				title,
				url,
				...(description === undefined ? {} : { description }),
				...(boundedMd === undefined ? {} : { markdown: boundedMd }),
				source,
			});
		}
	};

	if (Array.isArray(data)) {
		pushItems(data, "web");
	} else {
		const grouped = asRecord(data);
		if (grouped !== undefined) {
			for (const [source, list] of Object.entries(grouped)) pushItems(list, source);
		}
	}

	return { query: args.query, results: hits, total: hits.length };
}

/** Runs a Firecrawl v2 `/v2/scrape` request for one URL. */
export async function firecrawlScrape(
	options: FirecrawlClientOptions,
	args: ScrapeArgs,
	signal: AbortSignal | undefined,
): Promise<ScrapeReply> {
	const formats = args.formats === undefined || args.formats.length === 0 ? ["markdown"] : args.formats;
	const payload: Record<string, unknown> = {
		url: args.url,
		formats,
		onlyMainContent: args.onlyMainContent ?? true,
		...(args.waitForMs === undefined ? {} : { waitFor: args.waitForMs }),
		...(args.maxAgeMs === undefined ? {} : { maxAge: args.maxAgeMs }),
	};

	const { record: raw } = await requestJson(options, "POST", "/v2/scrape", payload, signal);
	const data = asRecord(raw.data) ?? raw;
	const metadata = asRecord(data.metadata);
	const title = metadata === undefined ? undefined : readString(metadata, "title");
	const statusCode = typeof metadata?.statusCode === "number" ? Math.round(metadata.statusCode) : undefined;
	const rawMarkdown = readString(data, "markdown");
	const rawHtml = readString(data, "html");
	const rawLinks = Array.isArray(data.links)
		? data.links.filter((l): l is string => typeof l === "string")
		: undefined;

	let truncated = false;
	let markdown: string | undefined;
	if (rawMarkdown !== undefined) {
		const bounded = truncateText(rawMarkdown, MAX_SCRAPE_CHARS);
		markdown = bounded.text;
		truncated = truncated || bounded.truncated;
	}
	let html: string | undefined;
	if (rawHtml !== undefined) {
		const bounded = truncateText(rawHtml, MAX_SCRAPE_CHARS);
		html = bounded.text;
		truncated = truncated || bounded.truncated;
	}
	let links: string[] | undefined;
	if (rawLinks !== undefined) {
		if (rawLinks.length > MAX_SCRAPE_LINKS) truncated = true;
		links = rawLinks.slice(0, MAX_SCRAPE_LINKS);
	}

	return {
		url: args.url,
		...(title === undefined ? {} : { title }),
		...(statusCode === undefined ? {} : { statusCode }),
		...(markdown === undefined ? {} : { markdown }),
		...(html === undefined ? {} : { html }),
		...(links === undefined ? {} : { links }),
		truncated,
	};
}

function classifyDevSource(url: string, title: string): "docs" | "github" | "issues" | "prs" | "readme" {
	const lowerUrl = url.toLowerCase();
	const lowerTitle = title.toLowerCase();
	if (lowerUrl.includes("github.com")) {
		if (lowerUrl.includes("/issues/")) return "issues";
		if (lowerUrl.includes("/pull/")) return "prs";
		if (lowerUrl.includes("readme") || lowerTitle.includes("readme")) return "readme";
		return "github";
	}
	if (lowerUrl.endsWith("/readme.md") || lowerTitle.includes("readme")) return "readme";
	return "docs";
}

function buildDevQuery(query: string, sources: DevSearchArgs["sources"]): string {
	if (sources === undefined || sources.length === 0) return query;
	if (sources.length === 1) {
		switch (sources[0]) {
			case "issues":
				return `${query} site:github.com inurl:issues`;
			case "prs":
				return `${query} site:github.com inurl:pull`;
			case "readme":
				return `${query} readme`;
			case "github":
				return `${query} site:github.com`;
			case "docs":
				return query;
		}
	}
	return query;
}

/** Queries Firecrawl's developer-focused technical documentation and GitHub index. */
export async function firecrawlDevSearch(
	options: FirecrawlClientOptions,
	args: DevSearchArgs,
	defaultLimit: number,
	signal: AbortSignal | undefined,
): Promise<DevSearchReply> {
	const limit = args.limit ?? defaultLimit;
	const payload: Record<string, unknown> = {
		query: buildDevQuery(args.query, args.sources),
		limit,
		categories: ["github", "research"],
		sources: ["web"],
		scrapeOptions: { formats: ["markdown"], onlyMainContent: true },
	};
	const { record: raw } = await requestJson(options, "POST", "/v2/search", payload, signal);
	const data = raw.data;
	const items: unknown[] = Array.isArray(data)
		? data
		: (() => {
				const grouped = asRecord(data);
				if (grouped === undefined) return [];
				return Object.values(grouped).flatMap((entry) => (Array.isArray(entry) ? entry : []));
			})();

	const results: DevSearchHit[] = [];
	for (const item of items) {
		const rec = asRecord(item);
		if (rec === undefined) continue;
		const url = readString(rec, "url");
		if (url === undefined) continue;
		const title = readString(rec, "title") ?? url;
		const rawSnippet = readString(rec, "markdown") ?? readString(rec, "description") ?? "";
		const snippet = truncateText(rawSnippet, 4_000).text;
		const inferredSource = classifyDevSource(url, title);
		if (args.sources !== undefined && args.sources.length > 0 && !args.sources.includes(inferredSource)) {
			continue;
		}
		results.push({ title, url, source: inferredSource, snippet });
	}
	return { query: args.query, results, total: results.length };
}
