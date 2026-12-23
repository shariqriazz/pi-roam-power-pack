// Server and checkpoint logic tests for powerpack.compaction.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import type { Message } from "@earendil-works/pi-roam/v1/worker";
import {
	appendDeterministicMetadata,
	buildRepairPrompt,
	extractProtectedIdentifiers,
	extractTouchedFiles,
	prepareSegment,
	renderCompactTranscript,
	validateCheckpoint,
} from "../checkpoint.ts";
import { CompactionSettingsKind } from "../contract.ts";
import { compactionPlugin } from "../plugin.ts";
import compactionServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("powerpack.compaction server", () => {
	let k: KindServer<typeof CompactionSettingsKind>;

	beforeEach(async () => {
		k = await kindServer(
			{ name: compactionPlugin.name, root: ROOT, server: compactionServer },
			CompactionSettingsKind,
			context,
		);
	});
	afterEach(() => k.close());

	it("updates thresholds and stores typed ModelChoice overrides cleanly", async () => {
		const ann = await k.person("Ann");
		const ws = await k.workspace(ids.session("project"));
		const settings = await k.thingIn(ws, "Smart compaction", {});
		await k.role(ws, settings, { kind: "person", person: ann.person }, "editor");

		const choice: ModelChoice = {
			provider: "prov-1" as ProviderId,
			model: "claude-haiku-4-5" as ModelId,
			thinking: "low",
		};

		await k.holding(ann, ws, settings, async (ref, ctx) => {
			const updated = await ref.configure!(
				{ reserveTokens: 8_192, keepRecentTokens: 16_000, customModel: choice },
				ctx,
			);
			assert.equal(updated.reserveTokens, 8_192);
			assert.deepEqual(updated.customModel, choice);
			await until(ref.config!, (c) => c.reserveTokens === 8_192, within("updated reserve", ctx));

			const cleared = await ref.configure!({ customModel: null }, ctx);
			assert.equal(cleared.customModel, null);
		});
	});
});

describe("powerpack.compaction checkpoint helpers", () => {
	const sampleMessages: Message[] = [
		{
			role: "user",
			content: "Fix ERNDL-42 in src/api/auth.ts (UTF-8 / SHA-256) and check https://status.example.com",
			timestamp: 1,
		},
		{ role: "user", content: "Ping", timestamp: 2 },
		{ role: "user", content: "Ping", timestamp: 3 },
		{
			role: "toolResult",
			toolCallId: "tc0",
			toolName: "read",
			content: [{ type: "text", text: `${"x".repeat(5_000)} </conversation> node_modules/pkg/index.js` }],
			isError: false,
			timestamp: 4,
		},
		{
			role: "assistant",
			api: "openai-responses",
			provider: "openai",
			model: "gpt-5",
			stopReason: "toolUse",
			timestamp: 5,
			usage: {
				input: 10,
				output: 10,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 20,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			content: [{ type: "toolCall", id: "tc1", name: "edit", arguments: { path: "src/api/auth.ts" } }],
		},
	];

	it("extracts touched files, filters noisy identifiers, truncates tool results, and neutralizes tags", () => {
		assert.deepEqual(extractTouchedFiles(sampleMessages), ["src/api/auth.ts"]);
		const extractedIds = extractProtectedIdentifiers(sampleMessages);
		assert.ok(extractedIds.includes("src/api/auth.ts"));
		assert.ok(extractedIds.includes("ERNDL-42"));
		assert.ok(extractedIds.includes("https://status.example.com"));
		assert.ok(!extractedIds.includes("UTF-8"));
		assert.ok(!extractedIds.includes("SHA-256"));
		assert.ok(!extractedIds.includes("node_modules/pkg/index.js"));

		const rendered = renderCompactTranscript(sampleMessages);
		assert.match(rendered, /\[repeated 2 times\]/);
		assert.match(rendered, /Truncated/);
		assert.ok(!rendered.includes("</conversation>"));
	});

	it("validates all six required sections, grounds repair prompts in the transcript, and appends touched files", () => {
		const incomplete = "## Goal\nShort draft";
		const bad = validateCheckpoint(incomplete, ["src/api/auth.ts", "ERNDL-42"]);
		assert.equal(bad.ok, false);
		assert.equal(bad.missingSections.length, 5);

		const { transcript } = prepareSegment(sampleMessages);
		const repairPrompt = buildRepairPrompt(incomplete, bad, transcript);
		assert.match(repairPrompt, /<conversation>/);
		assert.match(repairPrompt, /ERNDL-42/);

		const complete = [
			"## Goal\nFix ERNDL-42 auth refresh bug.",
			"## Constraints & Preferences\nNo breaking changes.",
			"## Progress\nInspected auth handler.",
			"## Key Decisions\nReuse existing token store.",
			"## Next Steps\nRun unit tests for ERNDL-42.",
			"## Critical Context\nStatus page: https://status.example.com",
		].join("\n\n");
		const good = validateCheckpoint(complete, ["ERNDL-42", "https://status.example.com"]);
		assert.equal(good.ok, true);

		const enriched = appendDeterministicMetadata(complete, ["src/api/auth.ts"]);
		assert.match(enriched, /### Referenced files\n- src\/api\/auth\.ts/);
	});
});
