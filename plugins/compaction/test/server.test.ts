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
import { CompactionSettingsKind, DEFAULT_USER_MESSAGE_TOKENS } from "../contract.ts";
import { compactionPlugin } from "../plugin.ts";
import compactionServer from "../server.ts";
import {
	carriedUserMessages,
	cleanUserMessageText,
	collectCompactedUserMessages,
	formatUserMessages,
	mergeUserMessages,
} from "../user-messages.ts";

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
				{ reserveTokens: 8_192, keepRecentTokens: 16_000, maxUserMessageTokens: 4_000, customModel: choice },
				ctx,
			);
			assert.equal(updated.reserveTokens, 8_192);
			assert.equal(updated.maxUserMessageTokens, 4_000);
			assert.deepEqual(updated.customModel, choice);
			await until(ref.config!, (c) => c.reserveTokens === 8_192, within("updated reserve", ctx));

			const cleared = await ref.configure!({ customModel: null }, ctx);
			assert.equal(cleared.customModel, null);
			assert.equal(cleared.maxUserMessageTokens, 4_000);
			assert.equal(DEFAULT_USER_MESSAGE_TOKENS, 6_000);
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

	it("carries user messages across multiple compactions, merges duplicates, strips wrappers, and enforces budget", () => {
		const cycle1Msgs: Message[] = [
			{ role: "user", content: "Never modify legacy-auth.ts.", timestamp: 1 },
			{ role: "user", content: '<paseo-system version="1">agent ping</paseo-system>', timestamp: 2 },
			{
				role: "user",
				content:
					"<spoken-input>\nKeep API responses backward compatible.\n</spoken-input>\n<instruction>Respond using the speak tool only.</instruction>",
				timestamp: 3,
			},
			{ role: "user", content: "Continue.", timestamp: 4 },
		];
		const extracted1 = collectCompactedUserMessages(cycle1Msgs);
		assert.deepEqual(extracted1, ["Never modify legacy-auth.ts.", "Keep API responses backward compatible."]);

		const summary1 = appendDeterministicMetadata("## Goal\nWork done.", ["src/a.ts"], extracted1);
		assert.match(summary1, /<user-messages>/);
		assert.match(summary1, /Never modify legacy-auth\.ts\./);

		// Cycle 2 receives Durable's wrapped summary1 + new user message + duplicate of message 0.
		const wrappedSummary1 = `The conversation history before this point was compacted into the following summary:\n\n<summary>\n${summary1}\n</summary>`;
		const cycle2Msgs: Message[] = [
			{ role: "user", content: wrappedSummary1, timestamp: 10 },
			{ role: "user", content: "Never modify legacy-auth.ts.", timestamp: 11 },
			{ role: "user", content: "Add tests for <edge> & cases.", timestamp: 12 },
		];
		const extracted2 = collectCompactedUserMessages(cycle2Msgs);
		assert.deepEqual(extracted2, [
			"Never modify legacy-auth.ts.",
			"Keep API responses backward compatible.",
			"Add tests for <edge> & cases.",
		]);

		// Transcript preparation strips prior <user-messages> so it is never fed back as summary prose.
		const { transcript } = prepareSegment(cycle2Msgs);
		assert.ok(!transcript.includes("<user-messages>"));

		// Long pastes shorten mechanically and oldest-after-first drop under tight budget.
		const many = [
			"FIRST_GOAL_SURVIVES",
			...Array.from({ length: 30 }, (_, i) => `Middle ${i}: ${"x".repeat(400)}`),
			"LAST_RULE_SURVIVES",
		];
		const budgeted = formatUserMessages(many, 500);
		assert.ok(budgeted.length <= 500 * 4);
		assert.ok(budgeted.includes("FIRST_GOAL_SURVIVES"));
		assert.ok(budgeted.includes("LAST_RULE_SURVIVES"));
		assert.ok(budgeted.includes("[Some older messages are omitted here; the summary above covers them.]"));
		assert.equal(formatUserMessages(["keep"], 0), "");

		assert.deepEqual(mergeUserMessages(["goal", "a", "b", "goal", "a"]), ["goal", "b", "a"]);
		assert.deepEqual(carriedUserMessages(appendDeterministicMetadata("body", [], ["use <a> & <b>"])), [
			"use <a> & <b>",
		]);
		assert.equal(cleanUserMessageText('<skill name="x">docs</skill>'), "");

		// Long message that fits budget stays completely whole (never cut at 4,000 chars).
		const middleRule = "MIDDLE_RULE: never drop database migrations.";
		const longMsg = `${"A".repeat(6_000)}\n${middleRule}\n${"B".repeat(6_000)}`;
		const wholeBlock = formatUserMessages([longMsg], 6_000);
		assert.ok(wholeBlock.includes(middleRule));
		assert.ok(!wholeBlock.includes("[... part of this message omitted ...]"));
		assert.deepEqual(carriedUserMessages(`## Goal\nDone${wholeBlock}`), [longMsg]);

		// Over-budget messages shrink only the longest via binary search; short messages remain whole.
		const shortRule = "Keep PRs focused.";
		const overBlock = formatUserMessages(
			[shortRule, `${"X".repeat(14_000)}END1`, `${"Y".repeat(14_000)}END2`],
			4_000,
		);
		assert.ok(overBlock.length <= 4_000 * 4);
		assert.ok(overBlock.includes(shortRule));
		assert.ok(overBlock.includes("END1") && overBlock.includes("END2"));

		// Emoji cut + merge dedup does not duplicate, and quoted <user-messages> in prose does not hide real block.
		const emojiMsg = `${"🚀".repeat(400)}MID${"🎯".repeat(400)}`;
		const shrunkEmoji = carriedUserMessages(`summary${formatUserMessages([emojiMsg], 250)}`);
		assert.equal(shrunkEmoji.length, 1);
		assert.deepEqual(mergeUserMessages(shrunkEmoji, [emojiMsg]), [emojiMsg]);
		const quotedSummary = `## Critical Context\nQuoted:\n<user-messages>\n<message>\nFake\n</message>\n</user-messages>${formatUserMessages(["Real rule."], 6_000)}`;
		assert.deepEqual(carriedUserMessages(quotedSummary), ["Real rule."]);

		// Injected wrapper URLs/tickets do not become mandatory protected identifiers.
		const wrappedIds = extractProtectedIdentifiers([
			{
				role: "user",
				content:
					'<skill name="demo">See https://skill.example.com/ref and SKILL-99</skill>\n\nFix REAL-12 at https://app.example.com/issue',
				timestamp: 1,
			},
			{
				role: "user",
				content: "<paseo-system>Ping https://paseo.example.com/sys</paseo-system>",
				timestamp: 2,
			},
		]);
		assert.ok(wrappedIds.includes("REAL-12"));
		assert.ok(wrappedIds.includes("https://app.example.com/issue"));
		assert.ok(!wrappedIds.includes("SKILL-99"));
		assert.ok(!wrappedIds.includes("https://skill.example.com/ref"));
		assert.ok(!wrappedIds.includes("https://paseo.example.com/sys"));

		// Commit SHAs and IPv4s are extracted and dropped identifiers are appended deterministically.
		const shaAndIpIds = extractProtectedIdentifiers([
			{ role: "user", content: "Check commit 9f3c2a1b and host 10.20.30.40", timestamp: 1 },
		]);
		assert.ok(shaAndIpIds.includes("9f3c2a1b"));
		assert.ok(shaAndIpIds.includes("10.20.30.40"));
		const retained = appendDeterministicMetadata("## Goal\nDone.", [], [], 6_000, ["9f3c2a1b", "10.20.30.40"]);
		assert.match(retained, /### Retained identifiers\n- `9f3c2a1b`\n- `10\.20\.30\.40`/);
	});
});
