// Server and format validation tests for powerpack.media.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { MEDIA_TOOLS, MediaToolsKind } from "../contract.ts";
import { mimeForKind, validateRegion } from "../formats.ts";
import { mediaPlugin } from "../plugin.ts";
import mediaServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("powerpack.media server", () => {
	let k: KindServer<typeof MediaToolsKind>;

	beforeEach(async () => {
		k = await kindServer({ name: mediaPlugin.name, root: ROOT, server: mediaServer }, MediaToolsKind, context);
	});
	afterEach(() => k.close());

	it("starts all media tools disabled by default and lets an Editor enable tools and typed ModelChoice helpers", async () => {
		const ann = await k.person("Ann");
		const ws = await k.workspace(ids.session("project"));
		const thing = await k.thingIn(ws, "Media", { disabled: [...MEDIA_TOOLS] });
		await k.role(ws, thing, { kind: "person", person: ann.person }, "editor");

		const choice: ModelChoice = {
			provider: "prov-google" as ProviderId,
			model: "gemini-2.5-flash" as ModelId,
			thinking: "low",
		};

		await k.holding(ann, ws, thing, async (ref, ctx) => {
			await until(ref.disabled!, (off) => off.length === 4, within("all tools off", ctx));
			await ref.switchTool!({ tool: "view-image", on: true }, ctx);
			await until(ref.disabled!, (off) => !off.includes("view-image"), within("view-image enabled", ctx));

			const updated = await ref.configure!({ imageModel: choice, maxFileMB: 30, maxViewsPerImage: 5 }, ctx);
			assert.deepEqual(updated.imageModel, choice);
			assert.equal(updated.maxFileMB, 30);
			assert.equal(updated.maxViewsPerImage, 5);
		});
	});
});

describe("powerpack.media formats", () => {
	it("detects supported image, video, and audio MIME types and validates crop regions", () => {
		assert.equal(mimeForKind("shot.PNG", "image"), "image/png");
		assert.equal(mimeForKind("clip.mp4", "video"), "video/mp4");
		assert.equal(mimeForKind("memo.m4a", "audio"), "audio/mp4");
		assert.equal(mimeForKind("archive.zip", "video"), undefined);

		assert.deepEqual(validateRegion([10, 20, 110, 220]), [10, 20, 110, 220]);
		assert.throws(() => validateRegion([100, 20, 50, 220]), /x2 > x1/);
		assert.throws(() => validateRegion([-1, 0, 10, 10]), /non-negative/);
	});
});
