// Server and fetcher tests for powerpack.webfetch: kind permissions, partial config, SSRF blocking, and HTML conversion.

import assert from "node:assert/strict";
import http from "node:http";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { WebFetchToolsKind } from "../contract.ts";
import { fetchUrl, isBlockedIp } from "../fetcher.ts";
import { htmlToMarkdown, htmlToText } from "../html-to-markdown.ts";
import { webfetchPlugin } from "../plugin.ts";
import webfetchServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("powerpack.webfetch server", () => {
	let k: KindServer<typeof WebFetchToolsKind>;

	beforeEach(async () => {
		k = await kindServer(
			{ name: webfetchPlugin.name, root: ROOT, server: webfetchServer },
			WebFetchToolsKind,
			context,
		);
	});
	afterEach(() => k.close());

	it("toggles switches and updates individual limits for an Editor, while Viewers are read-only", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const ws = await k.workspace(ids.session("project"));
		const thing = await k.thingIn(ws, "Web fetch", { disabled: [] });
		await k.role(ws, thing, { kind: "person", person: ann.person }, "editor");
		await k.role(ws, thing, { kind: "person", person: bob.person }, "viewer");

		await k.holding(ann, ws, thing, async (ref, ctx) => {
			await ref.switchTool!({ tool: "fetch", on: false }, ctx);
			await until(ref.disabled!, (off) => off.includes("fetch"), within("disabled switch", ctx));
			const updated = await ref.configure!({ allowPrivate: true, timeoutSeconds: 45 }, ctx);
			assert.equal(updated.allowPrivate, true);
			assert.equal(updated.timeoutSeconds, 45);
			await until(ref.allowPrivate!, (v) => v === true, within("allowPrivate", ctx));
		});

		await k.holding(bob, ws, thing, async (ref, ctx) => {
			assert.equal(ref.switchTool, undefined);
			assert.equal(ref.configure, undefined);
			await until(ref.timeoutSeconds!, (v) => v === 45, within("viewer read", ctx));
		});
	});
});

describe("powerpack.webfetch SSRF and HTML conversion", () => {
	it("blocks private, loopback, metadata, and IPv4-mapped IPv6 addresses", () => {
		for (const ip of [
			"127.0.0.1",
			"10.0.0.1",
			"172.16.5.10",
			"192.168.1.1",
			"169.254.169.254",
			"100.64.0.1",
			"::1",
			"::",
			"0:0:0:0:0:0:0:1",
			"::7f00:1",
			"::ffff:127.0.0.1",
			"::ffff:169.254.169.254",
			"::ffff:0:7f00:1",
			"2002:7f00:1::",
			"2001::1",
			"2001:db8::1",
			"64:ff9b::7f00:1",
			"100::1",
			"fc00::1",
			"fe80::1",
			"fec0::1",
			"ff02::1",
		]) {
			assert.equal(isBlockedIp(ip), true, `expected ${ip} to be blocked`);
		}
		assert.equal(isBlockedIp("93.184.216.34"), false);
		assert.equal(isBlockedIp("2606:2800:220:1:248:1893:25c8:1946"), false);
	});

	it("converts HTML headings, links, tables, multi-article pages, and large tables without stack overflow", () => {
		const html = `
			<html><body><main>
				<h1>Guide</h1>
				<script>alert("xss")</script>
				<p>Read <a href="/docs/start">the docs</a>.</p>
				<pre><code class="language-ts">const x = 1;</code></pre>
				<table><tr><th>Key</th><th>Val</th></tr><tr><td>A</td><td>1</td></tr></table>
			</main></body></html>
		`;
		const md = htmlToMarkdown(html, "https://example.com/app/");
		assert.match(md, /# Guide/);
		assert.match(md, /\[the docs\]\(https:\/\/example\.com\/docs\/start\)/);
		assert.match(md, /```ts\nconst x = 1;\n```/);
		assert.match(md, /\| Key \| Val \|/);
		assert.doesNotMatch(md, /alert/);

		const text = htmlToText(
			"<html><body><h1>Guide</h1><p>First</p><p>Second</p><script>bad()</script></body></html>",
		);
		assert.equal(text, "Guide\n\nFirst\n\nSecond");

		const multiArticle = htmlToMarkdown(
			"<html><body><article><h1>Post 1</h1></article><article><h1>Post 2</h1></article></body></html>",
			"https://example.com/",
		);
		assert.match(multiArticle, /# Post 1/);
		assert.match(multiArticle, /# Post 2/);

		const bigTable = `<table>${"<tr><td>1</td><td>2</td></tr>".repeat(5000)}</table>`;
		assert.match(htmlToMarkdown(bigTable, "https://example.com/"), /\| 1 \| 2 \|/);
	});

	it("caps compressed responses cleanly without hanging on TCP resets or leaking Secure cookies", async () => {
		const bomb = gzipSync(Buffer.alloc(2 * 1024 * 1024, 0x41));
		const server = http.createServer((req, res) => {
			if (req.url === "/bomb") {
				res.writeHead(200, { "Content-Type": "text/plain", "Content-Encoding": "gzip" });
				res.end(bomb);
				return;
			}
			if (req.url === "/reset") {
				res.writeHead(200, { "Content-Type": "text/plain", "Content-Encoding": "gzip" });
				res.write(bomb.subarray(0, 32));
				res.destroy();
				return;
			}
			if (req.url === "/secure-cookie") {
				res.writeHead(302, { Location: "/check-cookie", "Set-Cookie": "sid=secret; Secure; Path=/" });
				res.end();
				return;
			}
			if (req.url === "/check-cookie") {
				res.writeHead(200, { "Content-Type": "text/plain" });
				res.end(req.headers.cookie ?? "none");
				return;
			}
			res.writeHead(404);
			res.end();
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
		const addr = server.address();
		assert.ok(addr !== null && typeof addr !== "string");
		const baseUrl = `http://127.0.0.1:${addr.port}`;

		try {
			const truncated = await fetchUrl({
				url: `${baseUrl}/bomb`,
				format: "text",
				timeoutSeconds: 5,
				maxBytes: 1024,
				allowPrivate: true,
			});
			assert.equal(truncated.truncated, true);
			assert.ok(truncated.bytes <= 1024);

			await assert.rejects(
				fetchUrl({
					url: `${baseUrl}/reset`,
					format: "text",
					timeoutSeconds: 2,
					maxBytes: 1024 * 1024,
					allowPrivate: true,
				}),
				/prematurely|unexpected end|aborted|closed|hang up/i,
			);

			const cookieCheck = await fetchUrl({
				url: `${baseUrl}/secure-cookie`,
				format: "text",
				timeoutSeconds: 5,
				maxBytes: 1024,
				allowPrivate: true,
			});
			assert.equal(cookieCheck.content, "none");
		} finally {
			server.close();
		}
	});

	it("refuses localhost when allowPrivate is false and follows redirect cookies when allowed", async () => {
		const server = http.createServer((req, res) => {
			if (req.url === "/start") {
				res.writeHead(302, {
					Location: "/final",
					"Set-Cookie": "gate=ok; Path=/",
				});
				res.end();
				return;
			}
			if (req.url === "/final" && req.headers.cookie?.includes("gate=ok")) {
				res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
				res.end("<html><body><h1>Welcome</h1><p>Cookie verified.</p></body></html>");
				return;
			}
			res.writeHead(403);
			res.end("missing cookie");
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
		const addr = server.address();
		assert.ok(addr !== null && typeof addr !== "string");
		const baseUrl = `http://127.0.0.1:${addr.port}`;

		try {
			await assert.rejects(
				fetchUrl({
					url: `${baseUrl}/start`,
					format: "markdown",
					timeoutSeconds: 10,
					maxBytes: 1024 * 1024,
					allowPrivate: false,
				}),
				/blocked/,
			);

			const res = await fetchUrl({
				url: `${baseUrl}/start`,
				format: "markdown",
				timeoutSeconds: 10,
				maxBytes: 1024 * 1024,
				allowPrivate: true,
			});
			assert.equal(res.status, 200);
			assert.equal(res.finalUrl, `${baseUrl}/final`);
			assert.match(res.content, /# Welcome/);
			assert.match(res.content, /Cookie verified\./);
		} finally {
			server.close();
		}
	});
});
