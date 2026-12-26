// Worker facet for powerpack.firecrawl: exposes search, scrape, and dev_search proxied through the server.

import {
	agentKind,
	agentTool,
	bool,
	defineFacet,
	forbidden,
	Locate,
	NOT_ASKED,
	obj,
	oneOf,
	opt,
	type Static,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	answered,
	type CodeModeTool,
	defineTool,
	type GivenAnswer,
	getThingWith,
	type HarnessTool,
	type HeldThing,
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	managedPart,
	managedTools,
	noPlace,
	thingHarness,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { waitSettled } from "../../shared/switch-guard.ts";
import { frameUntrustedContent, truncateText } from "../../shared/text.ts";
import {
	ApiUrl,
	DEFAULT_SEARCH_LIMIT,
	DevSearchArgs,
	DevSearchReply,
	Disabled,
	FIRECRAWL_CHANGE_FIELDS,
	FIRECRAWL_SWITCHES,
	FirecrawlSwitch,
	type FirecrawlTool,
	FirecrawlToolsId,
	FirecrawlToolsKind,
	FirecrawlValues,
	KeySource,
	ScrapeArgs,
	ScrapeReply,
	SearchArgs,
	SearchLimit,
	SearchReply,
} from "./contract.ts";

type Held = HeldThing<typeof FirecrawlToolsKind>;

const MAX_MODEL_CHARS = 80_000;
const SEARCH_TOOL = agentTool(FirecrawlToolsKind.name, "search");
const SCRAPE_TOOL = agentTool(FirecrawlToolsKind.name, "scrape");
const DEV_SEARCH_TOOL = agentTool(FirecrawlToolsKind.name, "dev-search");

const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};
const THING_FROM = `\`thing\` from ${agentTool(Workspace.name, "things")}({ kind: "${agentKind(FirecrawlToolsKind.name)}" }) or a make's answer`;

/**
 * Finds the nearest thing with an API key, walking up ancestors only on the same `apiUrl`
 * so overriding the endpoint in a child workspace never forwards an ancestor key to a different host.
 */
function findKeyHolder(things: readonly Held[], nearest: Held): Held | undefined {
	const nearestUse = withTicks(nearest.ref, "use");
	if (nearestUse === undefined) return undefined;
	if (nearestUse.hasApiKey.value) return nearest;
	const targetUrl = nearestUse.apiUrl.value;
	for (let i = things.length - 2; i >= 0; i--) {
		const candidate = things[i]!;
		const use = withTicks(candidate.ref, "use");
		if (use?.hasApiKey.value && use.apiUrl.value === targetUrl) {
			return candidate;
		}
	}
	return undefined;
}

function buildTools(
	nearest: Held,
	keyHolder: Held,
	inEffect: (thing: FirecrawlToolsId) => boolean,
): readonly { readonly switchName: FirecrawlTool; readonly tool: HarnessTool }[] {
	const guard = (switchName: FirecrawlTool, tool: CodeModeTool): HarnessTool => ({
		...tool,
		execute: async (args, api, context) => {
			if (nearest.ref.state.value.kind === "loading") await waitSettled(nearest.ref.state, context);
			if (!inEffect(nearest.thing)) throw forbidden(`firecrawl: ${tool.name} is no longer in effect here`);
			const nearestUse = nearest.ref.state.value.kind === "live" ? withTicks(nearest.ref, "use") : undefined;
			if (nearestUse === undefined) throw forbidden(`firecrawl: ${tool.name} is not granted here`);
			if (nearestUse.disabled.value.includes(switchName)) {
				throw forbidden(`firecrawl: ${tool.name} is switched off here`);
			}
			if (keyHolder.ref.state.value.kind === "loading") await waitSettled(keyHolder.ref.state, context);
			const keyUse = keyHolder.ref.state.value.kind === "live" ? withTicks(keyHolder.ref, "use") : undefined;
			if (keyUse === undefined || !keyUse.hasApiKey.value) {
				throw forbidden("firecrawl: no Firecrawl API key is configured in Settings -> Firecrawl web");
			}
			return tool.execute(args, api, context);
		},
	});

	const effectiveLimit = (requested: number | undefined): number => {
		const use = nearest.ref.state.value.kind === "live" ? withTicks(nearest.ref, "use") : undefined;
		return requested ?? use?.defaultLimit.value ?? DEFAULT_SEARCH_LIMIT;
	};

	return [
		{
			switchName: "search",
			tool: guard(
				"search",
				defineTool({
					name: SEARCH_TOOL,
					description:
						"Searches the live web, news, images, GitHub, research, or PDFs through Firecrawl v2. Returns compact hits by default; set scrape: true to include page Markdown.",
					parameters: SearchArgs,
					structuredOutputSchema: SearchReply,
					replay: "safe",
					subject: ({ query }) => ({ query }),
					execute: async (args, _api, context) => {
						const reply = await chord(async (ctx) => {
							const ref = await getThingWith(FirecrawlToolsKind, keyHolder.thing, "use", ctx);
							return ref.search({ ...args, limit: effectiveLimit(args.limit) }, ctx);
						}, context);
						const lines = reply.results.map(
							(hit, idx) =>
								`${idx + 1}. ${hit.title}\n   ${hit.url}${hit.description ? `\n   ${hit.description}` : ""}${hit.markdown ? `\n\n${hit.markdown}` : ""}`,
						);
						const rawBody = lines.length === 0 ? "No results found." : lines.join("\n\n");
						const body = truncateText(rawBody, MAX_MODEL_CHARS).text;
						return {
							output: [{ type: "text", text: frameUntrustedContent(`firecrawl:search:${args.query}`, body) }],
							structuredOutput: reply,
							details: { query: args.query, total: reply.total },
						};
					},
				}),
			),
		},
		{
			switchName: "scrape",
			tool: guard(
				"scrape",
				defineTool({
					name: SCRAPE_TOOL,
					description:
						"Scrapes one JavaScript-rendered or difficult URL through Firecrawl v2 and returns main content as Markdown, HTML, or links.",
					parameters: ScrapeArgs,
					structuredOutputSchema: ScrapeReply,
					replay: "safe",
					subject: ({ url }) => ({ url }),
					execute: async (args, _api, context) => {
						const reply = await chord(async (ctx) => {
							const ref = await getThingWith(FirecrawlToolsKind, keyHolder.thing, "use", ctx);
							return ref.scrape(args, ctx);
						}, context);
						const sections: string[] = [];
						if (reply.markdown !== undefined) sections.push(reply.markdown);
						if (reply.html !== undefined) sections.push(reply.html);
						if (reply.links !== undefined && reply.links.length > 0) {
							sections.push(`Links (${reply.links.length}):\n${reply.links.join("\n")}`);
						}
						const rawContent = sections.length === 0 ? "(empty response)" : sections.join("\n\n");
						const content = truncateText(rawContent, MAX_MODEL_CHARS).text;
						return {
							output: [{ type: "text", text: frameUntrustedContent(args.url, content) }],
							structuredOutput: reply,
							details: { url: args.url, title: reply.title ?? null, statusCode: reply.statusCode ?? null },
						};
					},
				}),
			),
		},
		{
			switchName: "dev-search",
			tool: guard(
				"dev-search",
				defineTool({
					name: DEV_SEARCH_TOOL,
					description:
						"Searches technical documentation, GitHub repositories, issues, pull requests, and READMEs through Firecrawl.",
					parameters: DevSearchArgs,
					structuredOutputSchema: DevSearchReply,
					replay: "safe",
					subject: ({ query }) => ({ query }),
					execute: async (args, _api, context) => {
						const reply = await chord(async (ctx) => {
							const ref = await getThingWith(FirecrawlToolsKind, keyHolder.thing, "use", ctx);
							return ref.devSearch({ ...args, limit: effectiveLimit(args.limit) }, ctx);
						}, context);
						const lines = reply.results.map(
							(hit, idx) => `${idx + 1}. [${hit.source}] ${hit.title}\n   ${hit.url}\n${hit.snippet}`,
						);
						const rawBody = lines.length === 0 ? "No developer results found." : lines.join("\n\n");
						const body = truncateText(rawBody, MAX_MODEL_CHARS).text;
						return {
							output: [
								{ type: "text", text: frameUntrustedContent(`firecrawl:dev-search:${args.query}`, body) },
							],
							structuredOutput: reply,
							details: { query: args.query, total: reply.total },
						};
					},
				}),
			),
		},
	];
}

export default defineFacet((_host, self) => {
	thingTools(self, FirecrawlToolsKind, {
		description: "Firecrawl web: live web search, JS-rendered scraping, and developer docs search via Firecrawl v2.",
		instructions:
			"Use `search` for web discovery, `dev_search` for docs and GitHub issues/PRs, and `scrape` for JS-heavy pages. " +
			"For simple known URLs without spending search credits, prefer Web fetch.",
		tools: ({ here, given }) =>
			managedTools(here, FirecrawlToolsKind, [
				defineTool({
					name: "make",
					description: `Creates a Firecrawl settings override in a workspace (${WORKSPACE_FROM}). ${MAKER_NOTE}`,
					parameters: obj({ workspace: opt(WorkspaceId), disabled: opt(Disabled), ...FIRECRAWL_CHANGE_FIELDS }),
					structuredOutputSchema: obj({ thing: FirecrawlToolsId, applies: Applies }),
					scope: "main",
					execute: async ({ workspace, disabled, defaultLimit }, _api, context) => {
						const made = await chord(async (ctx) => {
							const nearest = withTicks(await inEffectAt(here, workspace, FirecrawlToolsKind, ctx), "read");
							const session = here.info.value.workspace;
							const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
							if (located.value.kind !== "ready") throw noPlace(session);
							const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
							const input = {
								disabled: disabled ?? [...(nearest?.disabled.value ?? [])],
								defaultLimit: defaultLimit ?? nearest?.defaultLimit.value ?? DEFAULT_SEARCH_LIMIT,
							};
							return {
								thing: await makeAsAgents(
									here,
									workspace,
									FirecrawlToolsKind,
									{ name: "Firecrawl web", input },
									ctx,
								),
								onPath,
							};
						}, context);
						const applies = made.onPath
							? APPLIES[await given(FirecrawlToolsKind, made.thing, context)]
							: "elsewhere";
						return answered({ thing: made.thing, applies });
					},
				}),
				defineTool({
					name: "config",
					description: `Reads Firecrawl switches and settings (${THING_FROM}).`,
					parameters: obj({ thing: FirecrawlToolsId }),
					structuredOutputSchema: obj({
						disabled: Disabled,
						apiUrl: ApiUrl,
						defaultLimit: SearchLimit,
						hasApiKey: bool(),
						keySource: KeySource,
					}),
					replay: "safe",
					scope: "main",
					execute: async ({ thing }, _api, context) =>
						answered(
							await chord(async (ctx) => {
								const ref = await getThingWith(FirecrawlToolsKind, thing, "read", ctx);
								return {
									disabled: [...ref.disabled.value],
									apiUrl: ref.apiUrl.value,
									defaultLimit: ref.defaultLimit.value,
									hasApiKey: ref.hasApiKey.value,
									keySource: ref.keySource.value,
								};
							}, context),
						),
				}),
				defineTool({
					name: "switch",
					description: `Turns one Firecrawl tool switch on or off (${THING_FROM}).`,
					parameters: obj({ thing: FirecrawlToolsId, tool: FirecrawlSwitch, on: bool() }),
					structuredOutputSchema: obj({ disabled: Disabled }),
					scope: "main",
					execute: async ({ thing, tool, on }, _api, context) =>
						answered({
							disabled: await chord(
								async (ctx) =>
									(await getThingWith(FirecrawlToolsKind, thing, "edit", ctx)).switchTool({ tool, on }, ctx),
								context,
							),
						}),
				}),
				defineTool({
					name: "configure",
					description: `Updates Firecrawl default search result limit (${THING_FROM}).`,
					parameters: obj({ thing: FirecrawlToolsId, ...FIRECRAWL_CHANGE_FIELDS }),
					structuredOutputSchema: FirecrawlValues,
					scope: "main",
					execute: async ({ thing, ...changes }, _api, context) =>
						answered(
							await chord(
								async (ctx) =>
									(await getThingWith(FirecrawlToolsKind, thing, "edit", ctx)).configure(changes, ctx),
								context,
							),
						),
				}),
			]),
	});

	let nearestNow: FirecrawlToolsId | undefined;
	const inEffect = (thing: FirecrawlToolsId) => thing === nearestNow;

	thingHarness(self, FirecrawlToolsKind, (things) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};
		const disabled = use.disabled.value;
		const keyHolder = findKeyHolder(things, nearest);
		const tools: HarnessTool[] =
			keyHolder === undefined
				? []
				: buildTools(nearest, keyHolder, inEffect)
						.filter(({ switchName }) => !disabled.includes(switchName))
						.map(({ tool }) => tool);
		const keyWatches = things
			.map((entry) => withTicks(entry.ref, "use")?.hasApiKey)
			.filter((w): w is NonNullable<typeof w> => w !== undefined);
		return {
			tools,
			...managedPart(disabled),
			again: againAll(
				againWhen([use.disabled], (off) => FIRECRAWL_SWITCHES.filter((s) => off.includes(s)).join(",")),
				...keyWatches.map((watch) => againWhen([watch], (ready) => ready)),
			),
		};
	});
});
