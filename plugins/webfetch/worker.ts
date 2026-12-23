// Worker facet for powerpack.webfetch: exposes `fetch` behind Code Mode plus kind management tools.

import {
	agentKind,
	agentTool,
	bool,
	defineFacet,
	described,
	forbidden,
	int,
	Locate,
	NOT_ASKED,
	obj,
	oneOf,
	opt,
	type Static,
	str,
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
	DEFAULT_MAX_BYTES,
	DEFAULT_TIMEOUT_SECONDS,
	Disabled,
	MaxBytes,
	TimeoutSeconds,
	WEBFETCH_CHANGE_FIELDS,
	WEBFETCH_SWITCHES,
	WebFetchSwitch,
	WebFetchToolsId,
	WebFetchToolsKind,
	WebFetchValues,
} from "./contract.ts";
import { type FetchFormat, fetchUrl } from "./fetcher.ts";

type Held = HeldThing<typeof WebFetchToolsKind>;

const MAX_MODEL_CHARS = 80_000;
const FETCH_TOOL = agentTool(WebFetchToolsKind.name, "fetch");
const Applies = oneOf("in-effect", "overridden", "not-yet", "elsewhere");
const APPLIES: Readonly<Record<GivenAnswer, Static<typeof Applies>>> = {
	last: "in-effect",
	"not-last": "overridden",
	"not-given": "not-yet",
};

const THING_FROM = `\`thing\` from ${agentTool(Workspace.name, "things")}({ kind: "${agentKind(WebFetchToolsKind.name)}" }) or a make's answer`;

const FetchResultSchema = obj({
	url: described(str(), "Requested URL."),
	finalUrl: described(str(), "Final URL after redirects."),
	status: described(int(), "HTTP status code."),
	contentType: described(str(), "Response Content-Type header."),
	format: described(oneOf("markdown", "text", "html"), "Format returned."),
	content: described(str(), "Extracted body text."),
	bytes: described(int(), "Decoded response bytes read."),
	truncated: described(bool(), "Whether the response or output was truncated."),
});

function buildFetchTool(
	held: Held,
	inEffect: (thing: WebFetchToolsId) => boolean,
	hintDefaults: { readonly timeoutSeconds: number; readonly maxBytes: number },
): CodeModeTool {
	return defineTool({
		name: FETCH_TOOL,
		description:
			"Fetches one known HTTP or HTTPS URL as Markdown, plain text, or HTML with SSRF protection and size limits.",
		parameters: obj({
			url: described(str({ min: 8, max: 4096 }), "The http:// or https:// URL to fetch."),
			format: opt(described(oneOf("markdown", "text", "html"), "Output format for HTML pages (default: markdown).")),
			timeoutSeconds: opt(
				described(
					int({ min: 5, max: 120 }),
					`Timeout in seconds (default: ${hintDefaults.timeoutSeconds}, capped by workspace settings).`,
				),
			),
			maxBytes: opt(
				described(
					int({ min: 1024, max: 25 * 1024 * 1024 }),
					`Maximum decoded bytes to read (capped at ${hintDefaults.maxBytes}).`,
				),
			),
			userAgent: opt(described(str({ max: 512 }), "Optional User-Agent header override.")),
		}),
		structuredOutputSchema: FetchResultSchema,
		replay: "safe",
		subject: ({ url, format }) => ({ url, ...(format === undefined ? {} : { format }) }),
		execute: async ({ url, format, timeoutSeconds, maxBytes, userAgent }, _api, context) => {
			if (held.ref.state.value.kind === "loading") await waitSettled(held.ref.state, context);
			if (!inEffect(held.thing)) throw forbidden(`webfetch: ${FETCH_TOOL} is no longer in effect here`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`webfetch: ${FETCH_TOOL} is not granted here`);
			if (use.disabled.value.includes("fetch")) throw forbidden(`webfetch: ${FETCH_TOOL} is switched off here`);

			const liveTimeout = use.timeoutSeconds.value;
			const liveMaxBytes = use.maxBytes.value;
			const liveAllowPrivate = use.allowPrivate.value;
			const effectiveTimeout = Math.min(timeoutSeconds ?? liveTimeout, liveTimeout);
			const effectiveMaxBytes = Math.min(maxBytes ?? liveMaxBytes, liveMaxBytes);
			const targetFormat: FetchFormat = format ?? "markdown";
			const result = await fetchUrl({
				url,
				format: targetFormat,
				timeoutSeconds: effectiveTimeout,
				maxBytes: effectiveMaxBytes,
				allowPrivate: liveAllowPrivate,
				userAgent,
				signal: context.abortSignal,
			});
			const bounded = truncateText(result.content, MAX_MODEL_CHARS);
			const framed = frameUntrustedContent(result.finalUrl, bounded.text);
			return {
				output: [{ type: "text", text: `HTTP ${result.status} (${result.contentType})\n\n${framed}` }],
				structuredOutput: {
					url: result.url,
					finalUrl: result.finalUrl,
					status: result.status,
					contentType: result.contentType,
					format: result.format,
					content: bounded.text,
					bytes: result.bytes,
					truncated: result.truncated || bounded.truncated,
				},
				details: {
					url: result.url,
					finalUrl: result.finalUrl,
					status: result.status,
					format: result.format,
					bytes: result.bytes,
					truncated: result.truncated || bounded.truncated,
				},
			};
		},
	});
}

export default defineFacet((_host, self) => {
	thingTools(self, WebFetchToolsKind, {
		description: "Web fetch: fetch known HTTP/HTTPS URLs as Markdown, plain text, or HTML with SSRF protection.",
		instructions:
			"Call `fetch({ url, format? })` to retrieve a specific known URL without spending search credits. " +
			"Workspace settings cap timeouts, response size, and private-network access.",
		tools: ({ here, given }) =>
			managedTools(here, WebFetchToolsKind, [
				defineTool({
					name: "make",
					description:
						`Creates a Web fetch settings override in a workspace (${WORKSPACE_FROM}; requires Admin for agents). ` +
						`${MAKER_NOTE}`,
					parameters: obj({
						workspace: opt(WorkspaceId),
						disabled: opt(Disabled),
						...WEBFETCH_CHANGE_FIELDS,
					}),
					structuredOutputSchema: obj({ thing: WebFetchToolsId, applies: Applies }),
					scope: "main",
					execute: async ({ workspace, disabled, allowPrivate, timeoutSeconds, maxBytes }, _api, context) => {
						const made = await chord(async (ctx) => {
							const nearest = withTicks(await inEffectAt(here, workspace, WebFetchToolsKind, ctx), "read");
							const session = here.info.value.workspace;
							const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
							if (located.value.kind !== "ready") throw noPlace(session);
							const onPath = located.value.path.some((row) => row.workspace === (workspace ?? session));
							const input = {
								disabled: disabled ?? [...(nearest?.disabled.value ?? [])],
								allowPrivate: allowPrivate ?? nearest?.allowPrivate.value ?? false,
								timeoutSeconds: timeoutSeconds ?? nearest?.timeoutSeconds.value ?? DEFAULT_TIMEOUT_SECONDS,
								maxBytes: maxBytes ?? nearest?.maxBytes.value ?? DEFAULT_MAX_BYTES,
							};
							return {
								thing: await makeAsAgents(
									here,
									workspace,
									WebFetchToolsKind,
									{ name: "Web fetch", input },
									ctx,
								),
								onPath,
							};
						}, context);
						const applies = made.onPath
							? APPLIES[await given(WebFetchToolsKind, made.thing, context)]
							: "elsewhere";
						return answered({ thing: made.thing, applies });
					},
				}),
				defineTool({
					name: "config",
					description: `Reads Web fetch switches and limits (${THING_FROM}).`,
					parameters: obj({ thing: WebFetchToolsId }),
					structuredOutputSchema: obj({
						disabled: Disabled,
						allowPrivate: bool(),
						timeoutSeconds: TimeoutSeconds,
						maxBytes: MaxBytes,
					}),
					replay: "safe",
					scope: "main",
					execute: async ({ thing }, _api, context) =>
						answered(
							await chord(async (ctx) => {
								const ref = await getThingWith(WebFetchToolsKind, thing, "read", ctx);
								return {
									disabled: [...ref.disabled.value],
									allowPrivate: ref.allowPrivate.value,
									timeoutSeconds: ref.timeoutSeconds.value,
									maxBytes: ref.maxBytes.value,
								};
							}, context),
						),
				}),
				defineTool({
					name: "switch",
					description: `Turns a Web fetch switch on or off (${THING_FROM}; Edit requires Admin for agents).`,
					parameters: obj({ thing: WebFetchToolsId, tool: WebFetchSwitch, on: bool() }),
					structuredOutputSchema: obj({ disabled: Disabled }),
					scope: "main",
					execute: async ({ thing, tool, on }, _api, context) =>
						answered({
							disabled: await chord(
								async (ctx) =>
									(await getThingWith(WebFetchToolsKind, thing, "edit", ctx)).switchTool({ tool, on }, ctx),
								context,
							),
						}),
				}),
				defineTool({
					name: "configure",
					description: `Updates Web fetch limits or private-network access (${THING_FROM}; Edit requires Admin for agents).`,
					parameters: obj({ thing: WebFetchToolsId, ...WEBFETCH_CHANGE_FIELDS }),
					structuredOutputSchema: WebFetchValues,
					scope: "main",
					execute: async ({ thing, ...changes }, _api, context) =>
						answered(
							await chord(
								async (ctx) =>
									(await getThingWith(WebFetchToolsKind, thing, "edit", ctx)).configure(changes, ctx),
								context,
							),
						),
				}),
			]),
	});

	let nearestNow: WebFetchToolsId | undefined;
	const inEffect = (thing: WebFetchToolsId) => thing === nearestNow;

	thingHarness(self, WebFetchToolsKind, (things) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};
		const disabled = use.disabled.value;
		const tools: HarnessTool[] = disabled.includes("fetch")
			? []
			: [
					buildFetchTool(nearest, inEffect, {
						timeoutSeconds: use.timeoutSeconds.value,
						maxBytes: use.maxBytes.value,
					}),
				];
		return {
			tools,
			...managedPart(disabled),
			again: againAll(
				againWhen([use.disabled], (off) => WEBFETCH_SWITCHES.filter((s) => off.includes(s)).join(",")),
				againWhen([use.allowPrivate], (v) => v),
				againWhen([use.timeoutSeconds], (v) => v),
				againWhen([use.maxBytes], (v) => v),
			),
		};
	});
});
