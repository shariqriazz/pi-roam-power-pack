// Shared contract for powerpack.firecrawl: per-place tool switches, API config, and server-side Firecrawl v2 methods.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { firecrawlPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const FIRECRAWL_TOOLS = ["search", "scrape", "dev-search"] as const;
export const FirecrawlTool = oneOf(...FIRECRAWL_TOOLS);
export type FirecrawlTool = (typeof FIRECRAWL_TOOLS)[number];

export const FIRECRAWL_SWITCHES = [...FIRECRAWL_TOOLS, MANAGE] as const;
export const FirecrawlSwitch = oneOf(...FIRECRAWL_SWITCHES);
export type FirecrawlSwitch = (typeof FIRECRAWL_SWITCHES)[number];

export const Disabled = arr(FirecrawlSwitch);

export const DEFAULT_API_URL = "https://api.firecrawl.dev";
export const DEFAULT_SEARCH_LIMIT = 5;

export const SearchLimit = int({ min: 1, max: 20 });
export const ApiUrl = str({ min: 8, max: 512 });

export const KeySource = oneOf("vault", "env", "none");
export type KeySource = Static<typeof KeySource>;

export const FIRECRAWL_CHANGE_FIELDS = {
	defaultLimit: opt(SearchLimit),
};

export const FirecrawlChange = obj(FIRECRAWL_CHANGE_FIELDS);

export const FirecrawlValues = obj({
	defaultLimit: SearchLimit,
});
export type FirecrawlValues = Static<typeof FirecrawlValues>;

export const SearchSource = oneOf("web", "news", "images");
export const SearchCategory = oneOf("github", "research", "pdf");

export const SearchArgs = obj({
	query: str({ min: 1, max: 1000 }),
	limit: opt(SearchLimit),
	sources: opt(arr(SearchSource)),
	categories: opt(arr(SearchCategory)),
	tbs: opt(str({ max: 64 })),
	location: opt(str({ max: 120 })),
	country: opt(str({ max: 16 })),
	scrape: opt(bool()),
});
export type SearchArgs = Static<typeof SearchArgs>;

export const SearchHit = obj({
	title: str(),
	url: str(),
	description: opt(str()),
	markdown: opt(str()),
	source: str(),
});
export type SearchHit = Static<typeof SearchHit>;

export const SearchReply = obj({
	query: str(),
	results: arr(SearchHit),
	total: int(),
});
export type SearchReply = Static<typeof SearchReply>;

export const ScrapeArgs = obj({
	url: str({ min: 8, max: 4096 }),
	onlyMainContent: opt(bool()),
	formats: opt(arr(oneOf("markdown", "html", "links"))),
	waitForMs: opt(int({ min: 0, max: 30_000 })),
	maxAgeMs: opt(int({ min: 0, max: 7 * 24 * 60 * 60 * 1000 })),
});
export type ScrapeArgs = Static<typeof ScrapeArgs>;

export const ScrapeReply = obj({
	url: str(),
	title: opt(str()),
	statusCode: opt(int()),
	markdown: opt(str()),
	html: opt(str()),
	links: opt(arr(str())),
	truncated: bool(),
});
export type ScrapeReply = Static<typeof ScrapeReply>;

export const DevSearchArgs = obj({
	query: str({ min: 1, max: 1000 }),
	limit: opt(SearchLimit),
	sources: opt(arr(oneOf("docs", "github", "issues", "prs", "readme"))),
});
export type DevSearchArgs = Static<typeof DevSearchArgs>;

export const DevSearchHit = obj({
	title: str(),
	url: str(),
	source: str(),
	snippet: str(),
});
export type DevSearchHit = Static<typeof DevSearchHit>;

export const DevSearchReply = obj({
	query: str(),
	results: arr(DevSearchHit),
	total: int(),
});
export type DevSearchReply = Static<typeof DevSearchReply>;

export const ConnectionTestReply = obj({
	ok: bool(),
	message: str(),
});
export type ConnectionTestReply = Static<typeof ConnectionTestReply>;

/**
 * Per-workspace configuration and server-proxied execution for Firecrawl v2 (`powerpack.firecrawl.tools`).
 * API keys and endpoint URLs are managed by people only (`credentials` tick) so agents can never redirect keys.
 */
export const FirecrawlToolsKind = firecrawlPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: {
		disabled: Disabled,
		apiUrl: str(),
		defaultLimit: int(),
		hasApiKey: bool(),
		keySource: KeySource,
	},
	methods: {
		switchTool: method(obj({ tool: FirecrawlSwitch, on: bool() }), Disabled),
		configure: method(FirecrawlChange, FirecrawlValues),
		setApiUrl: method(obj({ apiUrl: ApiUrl }), str()),
		setApiKey: method(obj({ apiKey: str({ min: 1, max: 512 }) }), bool()),
		clearApiKey: method(obj({}), bool()),
		testConnection: method(obj({}), ConnectionTestReply),
		search: method(SearchArgs, SearchReply),
		scrape: method(ScrapeArgs, ScrapeReply),
		devSearch: method(DevSearchArgs, DevSearchReply),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["disabled", "apiUrl", "defaultLimit", "hasApiKey", "keySource"],
			atLeast: viewer,
		},
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "search", "scrape", "devSearch"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
		credentials: {
			label: messages.message("tickCredentials"),
			for: "people",
			gives: ["read", "setApiUrl", "setApiKey", "clearApiKey", "testConnection"],
			atLeast: editor,
		},
	},
	input: obj({ disabled: Disabled, ...FIRECRAWL_CHANGE_FIELDS }),
	seed: { name: "Firecrawl web", input: { disabled: [] } },
});

export type FirecrawlToolsId = IdOf<typeof FirecrawlToolsKind>;
export const FirecrawlToolsId = str<FirecrawlToolsId>();
