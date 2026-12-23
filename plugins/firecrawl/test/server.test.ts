// Server and REST client tests for powerpack.firecrawl: switches, URL/credential custody, and v2 API parsing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { firecrawlCheckConnection, firecrawlDevSearch, firecrawlScrape, firecrawlSearch } from "../client.ts";
import { FirecrawlToolsKind } from "../contract.ts";
import { firecrawlPlugin } from "../plugin.ts";
import firecrawlServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("powerpack.firecrawl server", () => {
	let k: KindServer<typeof FirecrawlToolsKind>;

	beforeEach(async () => {
		k = await kindServer(
			{ name: firecrawlPlugin.name, root: ROOT, server: firecrawlServer },
			FirecrawlToolsKind,
			context,
		);
	});
	afterEach(() => k.close());

	it("guards apiUrl behind credentials tick, rejects query/hash/creds URLs, and enforces Editor vs Viewer ticks", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const ws = await k.workspace(ids.session("project"));
		const thing = await k.thingIn(ws, "Firecrawl web", { disabled: [] });
		await k.role(ws, thing, { kind: "person", person: ann.person }, "editor");
		await k.role(ws, thing, { kind: "person", person: bob.person }, "viewer");

		await k.holding(ann, ws, thing, async (ref, ctx) => {
			await ref.switchTool!({ tool: "scrape", on: false }, ctx);
			await until(ref.disabled!, (off) => off.includes("scrape"), within("scrape disabled", ctx));

			const updated = await ref.configure!({ defaultLimit: 8 }, ctx);
			assert.equal(updated.defaultLimit, 8);

			const savedUrl = await ref.setApiUrl!({ apiUrl: "https://firecrawl.internal/" }, ctx);
			assert.equal(savedUrl, "https://firecrawl.internal");
			await until(ref.apiUrl!, (u) => u === "https://firecrawl.internal", within("apiUrl updated", ctx));

			await refused(ref.setApiUrl!({ apiUrl: "ftp://bad.host" }, ctx), "invalid", "invalidApiUrl");
			await refused(ref.setApiUrl!({ apiUrl: "https://user:pass@bad.host" }, ctx), "invalid", "invalidApiUrl");
			await refused(ref.setApiUrl!({ apiUrl: "https://bad.host/?q=1" }, ctx), "invalid", "invalidApiUrl");
			await refused(ref.setApiUrl!({ apiUrl: "https://bad.host/#frag" }, ctx), "invalid", "invalidApiUrl");
		});

		await k.holding(bob, ws, thing, async (ref, ctx) => {
			assert.equal(ref.setApiKey, undefined);
			assert.equal(ref.setApiUrl, undefined);
			assert.equal(ref.configure, undefined);
			await until(ref.defaultLimit!, (n) => n === 8, within("viewer read", ctx));
		});
	});
});

describe("powerpack.firecrawl v2 HTTP client", () => {
	it("sends Bearer auth, rejects HTTP 200 error/HTML payloads, checks credit usage, and matches readme dev_search", async () => {
		const calls: { method: string; url: string; auth: string | null }[] = [];
		const mockFetch: typeof fetch = async (input, init) => {
			const url = String(input);
			const method = init?.method ?? "GET";
			const headers = new Headers(init?.headers);
			calls.push({ method, url, auth: headers.get("authorization") });
			if (url.endsWith("/v2/team/credit-usage")) {
				return new Response(JSON.stringify({ success: true, data: { remainingCredits: 420 } }), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				});
			}
			if (url.endsWith("/v2/search")) {
				const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
				if (body.query === "fail-200") {
					return new Response(JSON.stringify({ success: false, error: "quota exceeded" }), { status: 200 });
				}
				if (body.query === "html-200") {
					return new Response("<html><body>Not Firecrawl</body></html>", { status: 200 });
				}
				return new Response(
					JSON.stringify({
						success: true,
						data: {
							web: [
								{
									title: "Pi Roam README",
									url: "https://github.com/earendil-works/pi/blob/main/README.md",
									description: "Readme summary",
									markdown: "# Readme",
								},
								{
									title: "Issue 42",
									url: "https://github.com/earendil-works/pi/issues/42",
									description: "Issue summary",
									markdown: "# Issue 42",
								},
							],
						},
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			return new Response(
				JSON.stringify({
					success: true,
					data: {
						markdown: "# Rendered Page",
						links: Array.from({ length: 250 }, (_, i) => `https://example.com/${i}`),
						metadata: { title: "Rendered", statusCode: 200 },
					},
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		};

		const client = { apiUrl: "https://api.firecrawl.dev/", apiKey: "fc-secret-test", fetchImpl: mockFetch };
		const creditMsg = await firecrawlCheckConnection(client, undefined);
		assert.match(creditMsg, /420 credits remaining/);

		const search = await firecrawlSearch(client, { query: "pi roam", limit: 3 }, 5, undefined);
		assert.equal(search.total, 2);
		assert.equal(calls[0]?.auth, "Bearer fc-secret-test");

		await assert.rejects(firecrawlSearch(client, { query: "fail-200" }, 5, undefined), /quota exceeded/);
		await assert.rejects(firecrawlSearch(client, { query: "html-200" }, 5, undefined), /valid JSON/);

		const scrape = await firecrawlScrape(client, { url: "https://example.com" }, undefined);
		assert.equal(scrape.title, "Rendered");
		assert.equal(scrape.links?.length, 200);
		assert.equal(scrape.truncated, true);

		const readmeHits = await firecrawlDevSearch(client, { query: "roam", sources: ["readme"] }, 5, undefined);
		assert.equal(readmeHits.total, 1);
		assert.equal(readmeHits.results[0]?.source, "readme");
	});
});
