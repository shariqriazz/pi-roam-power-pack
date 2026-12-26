// Server facet for powerpack.firecrawl: manages settings, vault-backed API keys, and server-side Firecrawl API calls.

import {
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	nul,
	obj,
	type PiRoamPrincipal,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { inKindOrder, toggleDisabled } from "../../shared/switches.ts";
import { firecrawlCheckConnection, firecrawlDevSearch, firecrawlScrape, firecrawlSearch } from "./client.ts";
import {
	DEFAULT_API_URL,
	DEFAULT_SEARCH_LIMIT,
	Disabled,
	FIRECRAWL_SWITCHES,
	type FirecrawlSwitch,
	type FirecrawlTool,
	FirecrawlToolsKind,
	type FirecrawlValues,
	type KeySource,
	SearchLimit,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { firecrawlPlugin } from "./plugin.ts";

const StoredState = obj({
	disabled: Disabled,
	apiUrl: str(),
	defaultLimit: SearchLimit,
	secretToken: union([str(), nul()]),
});

const EMPTY_STATE = {
	disabled: [] as FirecrawlSwitch[],
	apiUrl: DEFAULT_API_URL,
	defaultLimit: DEFAULT_SEARCH_LIMIT,
	secretToken: null as string | null,
};

const SettingsValue = firecrawlPlugin.thingValue(FirecrawlToolsKind, "settings", {
	version: 1,
	schema: StoredState,
	empty: EMPTY_STATE,
});

/** Validates a plain http(s) base URL, rejecting embedded credentials, query strings, and fragments. */
function validateApiUrl(raw: string): string {
	const trimmed = raw.trim().replace(/\/+$/, "");
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw invalid("args", "firecrawl: invalid API URL", { message: messages.message("invalidApiUrl") });
	}
	if (
		(parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
		parsed.username !== "" ||
		parsed.password !== "" ||
		parsed.search !== "" ||
		parsed.hash !== ""
	) {
		throw invalid("args", "firecrawl: invalid API URL", { message: messages.message("invalidApiUrl") });
	}
	return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

function keySourceOf(secretToken: string | null, apiUrl: string): KeySource {
	if (secretToken !== null) return "vault";
	// Only fall back to FIRECRAWL_API_KEY on the default Firecrawl endpoint so custom URLs never receive env keys.
	if (apiUrl === DEFAULT_API_URL && Boolean(process.env.FIRECRAWL_API_KEY?.trim())) return "env";
	return "none";
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export default defineFacet((host) => {
	thingServer(host, FirecrawlToolsKind, {
		values: [SettingsValue],
		implement: ({ thing, self }) => {
			const settings = SettingsValue.at(self, thing);

			const resolveApiKey = async (ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const snap = settings.value.value;
				if (snap.secretToken !== null) {
					const secrets = await ctx.get(Secrets, {});
					return withSecret(secrets, { thing, token: snap.secretToken }, (bytes) => decoder.decode(bytes), ctx);
				}
				if (snap.apiUrl === DEFAULT_API_URL) {
					const envKey = process.env.FIRECRAWL_API_KEY?.trim();
					if (envKey !== undefined && envKey !== "") return envKey;
				}
				throw invalid("args", "firecrawl: missing API key", { message: messages.message("missingApiKey") });
			};

			const ensureEnabled = (tool: FirecrawlTool): void => {
				if (settings.value.value.disabled.includes(tool)) {
					throw forbidden(`firecrawl: ${tool} is switched off here`);
				}
			};

			return {
				disabled: () => self.derive([settings.value], ([v]) => v.disabled),
				apiUrl: () => self.derive([settings.value], ([v]) => v.apiUrl),
				defaultLimit: () => self.derive([settings.value], ([v]) => v.defaultLimit),
				keySource: () => self.derive([settings.value], ([v]) => keySourceOf(v.secretToken, v.apiUrl)),
				hasApiKey: () => self.derive([settings.value], ([v]) => keySourceOf(v.secretToken, v.apiUrl) !== "none"),
				switchTool: async ({ tool, on }, ctx) => {
					let result: FirecrawlSwitch[] = [];
					await settings.update((current) => {
						const disabled = inKindOrder(toggleDisabled(current.disabled, tool, on), FIRECRAWL_SWITCHES);
						result = [...disabled];
						return { ...current, disabled };
					}, ctx);
					return result;
				},
				configure: async ({ defaultLimit }, ctx) => {
					let result: FirecrawlValues = { defaultLimit: DEFAULT_SEARCH_LIMIT };
					await settings.update((current) => {
						const nextLimit = defaultLimit ?? current.defaultLimit;
						result = { defaultLimit: nextLimit };
						return { ...current, defaultLimit: nextLimit };
					}, ctx);
					return result;
				},
				setApiUrl: async ({ apiUrl }, ctx) => {
					const checked = validateApiUrl(apiUrl);
					let previousToken: string | null = null;
					await settings.update((current) => {
						// Clear any stored key if the destination origin changes so keys are never sent to a new host.
						const originChanged = new URL(current.apiUrl).origin !== new URL(checked).origin;
						if (originChanged && current.secretToken !== null) {
							previousToken = current.secretToken;
							return { ...current, apiUrl: checked, secretToken: null };
						}
						return { ...current, apiUrl: checked };
					}, ctx);
					if (previousToken !== null) {
						const secrets = await ctx.get(Secrets, {}).catch(() => undefined);
						await secrets?.remove({ thing, token: previousToken }, ctx).catch(() => {});
					}
					return checked;
				},
				setApiKey: async ({ apiKey }, ctx) => {
					const trimmed = apiKey.trim();
					if (trimmed === "") {
						throw invalid("args", "firecrawl: API key must not be empty", {
							message: messages.message("missingApiKey"),
						});
					}
					const secrets = await ctx.get(Secrets, {});
					const bytes = encoder.encode(trimmed);
					let newToken: string;
					try {
						newToken = await secrets.put({ thing, value: bytes }, ctx);
					} finally {
						bytes.fill(0);
					}
					let previousToken: string | null = null;
					try {
						await settings.update((current) => {
							previousToken = current.secretToken;
							return { ...current, secretToken: newToken };
						}, ctx);
					} catch (error) {
						await secrets.remove({ thing, token: newToken }, ctx).catch(() => {});
						throw error;
					}
					if (previousToken !== null && previousToken !== newToken) {
						await secrets.remove({ thing, token: previousToken }, ctx).catch(() => {});
					}
					return true;
				},
				clearApiKey: async (_args, ctx) => {
					let previousToken: string | null = null;
					let remainingSource: KeySource = "none";
					await settings.update((current) => {
						previousToken = current.secretToken;
						remainingSource = keySourceOf(null, current.apiUrl);
						return { ...current, secretToken: null };
					}, ctx);
					if (previousToken !== null) {
						const secrets = await ctx.get(Secrets, {}).catch(() => undefined);
						await secrets?.remove({ thing, token: previousToken }, ctx).catch(() => {});
					}
					return remainingSource !== "none";
				},
				testConnection: async (_args, ctx) => {
					try {
						const apiKey = await resolveApiKey(ctx);
						const message = await firecrawlCheckConnection(
							{ apiUrl: settings.value.value.apiUrl, apiKey },
							ctx.abortSignal,
						);
						return { ok: true, message };
					} catch (error) {
						return { ok: false, message: error instanceof Error ? error.message : String(error) };
					}
				},
				search: async (args, ctx) => {
					ensureEnabled("search");
					const apiKey = await resolveApiKey(ctx);
					return firecrawlSearch(
						{ apiUrl: settings.value.value.apiUrl, apiKey },
						args,
						settings.value.value.defaultLimit,
						ctx.abortSignal,
					);
				},
				scrape: async (args, ctx) => {
					ensureEnabled("scrape");
					const apiKey = await resolveApiKey(ctx);
					return firecrawlScrape({ apiUrl: settings.value.value.apiUrl, apiKey }, args, ctx.abortSignal);
				},
				devSearch: async (args, ctx) => {
					ensureEnabled("dev-search");
					const apiKey = await resolveApiKey(ctx);
					return firecrawlDevSearch(
						{ apiUrl: settings.value.value.apiUrl, apiKey },
						args,
						settings.value.value.defaultLimit,
						ctx.abortSignal,
					);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValue.start(
				thing,
				{
					disabled: inKindOrder(input.disabled, FIRECRAWL_SWITCHES),
					apiUrl: DEFAULT_API_URL,
					defaultLimit: input.defaultLimit ?? DEFAULT_SEARCH_LIMIT,
					secretToken: null,
				},
				ctx,
			);
		},
	});
});
