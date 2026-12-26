// Worker facet for powerpack.media: direct view_image (crop & cap) plus ask_image, ask_video, ask_audio via ExecutionEnv + api.models.

import {
	agentTool,
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	defineFacet,
	described,
	forbidden,
	int,
	num,
	obj,
	opt,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { Api, ExecutionEnv, Model, ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	defineTool,
	type HarnessTool,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { modelChoiceKey } from "../../shared/model.ts";
import { waitSettled } from "../../shared/switch-guard.ts";
import { MEDIA_SWITCHES, type MediaTool, type MediaToolsId, MediaToolsKind } from "./contract.ts";
import { type CropRegion, mimeForKind, validateRegion } from "./formats.ts";

const VIEW_IMAGE_TOOL = agentTool(MediaToolsKind.name, "view-image");
const ASK_IMAGE_TOOL = agentTool(MediaToolsKind.name, "ask-image");
const ASK_VIDEO_TOOL = agentTool(MediaToolsKind.name, "ask-video");
const ASK_AUDIO_TOOL = agentTool(MediaToolsKind.name, "ask-audio");

const MAX_VIEW_TRACKER_ENTRIES = 2_048;
const CODE_MODE_MEDIA_TOOLS: readonly MediaTool[] = ["ask-image", "ask-video", "ask-audio"];

async function resolveLocalRegularFile(env: ExecutionEnv, filePath: string, context: Context): Promise<string> {
	const canonical = await env.canonicalPath(filePath, context);
	if (!canonical.ok) throw new Error(`media: could not resolve ${filePath}: ${canonical.error.message}`);
	const info = await env.fileInfo(canonical.value, context);
	if (!info.ok) throw new Error(`media: could not inspect ${filePath}: ${info.error.message}`);
	if (info.value.kind !== "file") throw new Error(`media: ${filePath} is not a regular file`);
	return canonical.value;
}

async function readBinaryFromEnv(
	env: ExecutionEnv,
	filePath: string,
	maxBytes: number,
	context: Context,
): Promise<Uint8Array> {
	const opened = await env.openBinaryReader(filePath, undefined, context);
	if (!opened.ok) throw new Error(`media: could not open ${filePath}: ${opened.error.message}`);
	const reader = opened.value;
	try {
		const info = await reader.info(context);
		if (!info.ok) throw new Error(`media: could not inspect ${filePath}: ${info.error.message}`);
		const size = info.value.size;
		if (size > maxBytes) {
			const mb = (size / (1024 * 1024)).toFixed(1);
			const limitMb = Math.round(maxBytes / (1024 * 1024));
			throw new Error(
				`media: ${filePath} is ${mb} MB, exceeding the ${limitMb} MB limit. Trim or compress it with ffmpeg first.`,
			);
		}
		if (size === 0) return new Uint8Array(0);
		const slice = await reader.read(0, size, context);
		if (!slice.ok) throw new Error(`media: failed reading ${filePath}: ${slice.error.message}`);
		return slice.value;
	} finally {
		await reader.close(BACKGROUND_CONTEXT).catch(() => {});
	}
}

async function cropImageOnMachine(
	env: ExecutionEnv,
	canonicalPath: string,
	region: CropRegion,
	maxBytes: number,
	context: Context,
): Promise<{ readonly bytes: Uint8Array; readonly mimeType: string }> {
	const [x1, y1, x2, y2] = region;
	const width = x2 - x1;
	const height = y2 - y1;
	const created = await env.createTempFile({ prefix: "pi-crop-", suffix: ".png" }, context);
	if (!created.ok) throw new Error(`media: could not create temp file for crop: ${created.error.message}`);
	const tmpOut = created.value;
	let stderr = "";
	try {
		const crop = await env.exec(
			// Prefix with `file:` so FFmpeg never interprets a filename as an HTTP/concat protocol URL.
			[
				"ffmpeg",
				"-y",
				"-i",
				`file:${canonicalPath}`,
				"-vf",
				`crop=${width}:${height}:${x1}:${y1}`,
				"-frames:v",
				"1",
				tmpOut,
			],
			{
				onOutput: (chunk, _ctx, { stream }) => {
					if (stream === "stderr" && stderr.length < 4096) stderr += chunk;
				},
			},
			context,
		);
		if (!crop.ok) {
			throw new Error(`media: region crop failed to invoke ffmpeg (${crop.error.message})`);
		}
		if (crop.value.exitCode !== 0) {
			const detail = stderr.trim().split("\n").slice(-3).join(" | ");
			throw new Error(
				detail === ""
					? "media: region cropping failed (ensure ffmpeg is installed and crop bounds fit the image)"
					: `media: ffmpeg crop failed: ${detail}`,
			);
		}
		const bytes = await readBinaryFromEnv(env, tmpOut, maxBytes, context);
		return { bytes, mimeType: "image/png" };
	} finally {
		await env.remove(tmpOut, { force: true }, BACKGROUND_CONTEXT).catch(() => {});
	}
}

function readModelText(content: readonly { readonly type: string; readonly text?: string }[]): string {
	return content
		.filter(
			(part): part is { readonly type: "text"; readonly text: string } =>
				part.type === "text" && typeof part.text === "string",
		)
		.map((part) => part.text)
		.join("\n")
		.trim();
}

async function resolveHelperModel(
	choice: ModelChoice | null,
	label: string,
	api: ToolExecutionApi,
	context: Context,
): Promise<Model<Api>> {
	if (choice !== null) {
		const picked = api.models.getModel(choice.provider, choice.model);
		if (picked !== undefined) return picked;
	}
	const agent = await api.agent(context);
	if (agent.model !== undefined) {
		const active = api.models.getModel(agent.model.provider, agent.model.modelId);
		if (active !== undefined) return active;
	}
	throw new Error(
		choice === null
			? `media: no active model is available for ${label} analysis`
			: `media: configured ${label} model ${choice.model} is not loaded in this session`,
	);
}

// Only Google Gemini adapters forward arbitrary inline `video/*` and `audio/*` MIME attachments.
function supportsInlineNonImage(model: Model<Api>): boolean {
	return model.api.startsWith("google-");
}

export default defineFacet((_host, self) => {
	const viewCounts = new Map<string, number>();

	let nearestNow: MediaToolsId | undefined;
	const inEffect = (thing: MediaToolsId) => thing === nearestNow;

	thingHarness(self, MediaToolsKind, (things) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};
		const disabled = use.disabled.value;

		const liveLimits = () => {
			const live = nearest.ref.state.value.kind === "live" ? withTicks(nearest.ref, "use") : undefined;
			return {
				maxBytes: (live?.maxFileMB.value ?? use.maxFileMB.value) * 1024 * 1024,
				maxViews: live?.maxViewsPerImage.value ?? use.maxViewsPerImage.value,
				imageModel: live?.imageModel.value ?? use.imageModel.value,
				videoModel: live?.videoModel.value ?? use.videoModel.value,
				audioModel: live?.audioModel.value ?? use.audioModel.value,
			};
		};

		const ensureLive = async (switchName: MediaTool, toolName: string, context: Context): Promise<void> => {
			if (nearest.ref.state.value.kind === "loading") await waitSettled(nearest.ref.state, context);
			if (!inEffect(nearest.thing)) throw forbidden(`media: ${toolName} is no longer in effect here`);
			const nowUse = nearest.ref.state.value.kind === "live" ? withTicks(nearest.ref, "use") : undefined;
			if (nowUse === undefined) throw forbidden(`media: ${toolName} is not granted here`);
			if (nowUse.disabled.value.includes(switchName)) {
				throw forbidden(`media: ${toolName} is switched off here`);
			}
		};

		const askBinaryMedia = async (
			kind: "video" | "audio",
			path: string,
			question: string,
			api: ToolExecutionApi,
			context: Context,
		) => {
			await ensureLive(
				kind === "video" ? "ask-video" : "ask-audio",
				kind === "video" ? ASK_VIDEO_TOOL : ASK_AUDIO_TOOL,
				context,
			);
			const env = api.env;
			if (env === undefined) throw new Error("media: no machine environment is available");
			const mimeType = mimeForKind(path, kind);
			if (mimeType === undefined) {
				throw new Error(
					kind === "video"
						? `media: unsupported video format for ${path}. Convert to mp4 or webm with ffmpeg.`
						: `media: unsupported audio format for ${path}. Convert to wav, mp3, or ogg with ffmpeg.`,
				);
			}
			const limits = liveLimits();
			const model = await resolveHelperModel(
				kind === "video" ? limits.videoModel : limits.audioModel,
				kind,
				api,
				context,
			);
			if (!supportsInlineNonImage(model)) {
				throw new Error(
					`media: ${kind} analysis requires a Google Gemini model supporting inline ${kind} data (got ${model.api})`,
				);
			}
			const canonical = await resolveLocalRegularFile(env, path, context);
			const bytes = await readBinaryFromEnv(env, canonical, limits.maxBytes, context);
			const rawBase64 = Buffer.from(bytes).toString("base64");
			const reply = await api.models.complete(
				model,
				{
					messages: [
						{
							role: "user",
							timestamp: api.now(),
							content: [
								{
									type: "text",
									text: `${question}\n\n[${kind === "video" ? "Video" : "Audio"} attachment: ${path} (${mimeType}, ${bytes.byteLength} bytes)]`,
								},
								// Pi's message union types inline binary attachments on `type: "image"`; Gemini forwards `mimeType` verbatim.
								{ type: "image", data: rawBase64, mimeType } as never,
							],
						},
					],
				},
				{ signal: context.abortSignal },
			);
			if (reply.stopReason === "aborted") {
				context.abortSignal?.throwIfAborted();
				throw new Error(`media: ${kind} analysis aborted`);
			}
			if (reply.stopReason === "error") throw new Error(`media: ${reply.errorMessage ?? "helper model failed"}`);
			const answer = readModelText(reply.content);
			return { output: [{ type: "text" as const, text: answer }], structuredOutput: { path, mimeType, answer } };
		};

		const candidates: readonly { readonly switchName: MediaTool; readonly tool: HarnessTool }[] = [
			{
				switchName: "view-image",
				tool: defineTool({
					name: VIEW_IMAGE_TOOL,
					// Direct tool so `{ type: "image" }` output blocks reach the model instead of being stripped by Code Mode.
					direct: true,
					description:
						"Shows an image file from the session machine directly to the model, optionally cropping `[x1, y1, x2, y2]` pixels at full resolution.",
					parameters: obj({
						path: described(str({ min: 1, max: 2048 }), "Path to the image file on the session machine."),
						region: opt(described(arr(num(), { min: 4, max: 4 }), "Optional pixel crop [x1, y1, x2, y2].")),
					}),
					structuredOutputSchema: obj({
						path: str(),
						mimeType: str(),
						bytes: int(),
						viewsUsed: int(),
					}),
					replay: "safe",
					subject: ({ path }) => ({ path }),
					execute: async ({ path, region }, api, context) => {
						await ensureLive("view-image", VIEW_IMAGE_TOOL, context);
						const env = api.env;
						if (env === undefined) {
							throw new Error("media: no machine environment is available for this conversation");
						}
						const baseMime = mimeForKind(path, "image");
						if (baseMime === undefined) {
							throw new Error(
								`media: unsupported image format for ${path} (supported: png, jpg, jpeg, webp, gif)`,
							);
						}
						const normalizedRegion = region === undefined ? undefined : validateRegion(region);
						const canonical = await resolveLocalRegularFile(env, path, context);
						const limits = liveLimits();
						const key = `${api.conversationId}:${canonical}:${normalizedRegion === undefined ? "full" : normalizedRegion.join(",")}`;
						const nextCount = (viewCounts.get(key) ?? 0) + 1;
						if (limits.maxViews > 0 && nextCount > limits.maxViews) {
							throw new Error(
								`media: view limit reached (${limits.maxViews}) for ${path}${normalizedRegion ? ` [${normalizedRegion.join(",")}]` : ""} in this conversation`,
							);
						}

						const loaded =
							normalizedRegion === undefined
								? {
										bytes: await readBinaryFromEnv(env, canonical, limits.maxBytes, context),
										mimeType: baseMime,
									}
								: await cropImageOnMachine(env, canonical, normalizedRegion, limits.maxBytes, context);

						if (viewCounts.size >= MAX_VIEW_TRACKER_ENTRIES && !viewCounts.has(key)) {
							const oldest = viewCounts.keys().next().value;
							if (oldest !== undefined) viewCounts.delete(oldest);
						}
						viewCounts.set(key, nextCount);

						const base64 = Buffer.from(loaded.bytes).toString("base64");
						return {
							output: [
								{ type: "text", text: `Image ${path} (${loaded.mimeType}, ${loaded.bytes.byteLength} bytes).` },
								{ type: "image", data: base64, mimeType: loaded.mimeType },
							],
							structuredOutput: {
								path,
								mimeType: loaded.mimeType,
								bytes: loaded.bytes.byteLength,
								viewsUsed: nextCount,
							},
						};
					},
				}),
			},
			{
				switchName: "ask-image",
				tool: defineTool({
					name: ASK_IMAGE_TOOL,
					description:
						"Asks a vision model a question about an image (or cropped region) and returns text only without adding pixels to the main conversation.",
					parameters: obj({
						path: described(str({ min: 1, max: 2048 }), "Path to the image file on the session machine."),
						question: described(str({ min: 1, max: 4000 }), "Question to answer about the image."),
						region: opt(described(arr(num(), { min: 4, max: 4 }), "Optional pixel crop [x1, y1, x2, y2].")),
					}),
					structuredOutputSchema: obj({ path: str(), answer: str() }),
					replay: "safe",
					subject: ({ path }) => ({ path }),
					execute: async ({ path, question, region }, api, context) => {
						await ensureLive("ask-image", ASK_IMAGE_TOOL, context);
						const env = api.env;
						if (env === undefined) throw new Error("media: no machine environment is available");
						const baseMime = mimeForKind(path, "image");
						if (baseMime === undefined) throw new Error(`media: unsupported image format for ${path}`);
						const normalizedRegion = region === undefined ? undefined : validateRegion(region);
						const limits = liveLimits();
						const model = await resolveHelperModel(limits.imageModel, "image", api, context);
						const canonical = await resolveLocalRegularFile(env, path, context);
						const loaded =
							normalizedRegion === undefined
								? {
										bytes: await readBinaryFromEnv(env, canonical, limits.maxBytes, context),
										mimeType: baseMime,
									}
								: await cropImageOnMachine(env, canonical, normalizedRegion, limits.maxBytes, context);
						const reply = await api.models.complete(
							model,
							{
								messages: [
									{
										role: "user",
										timestamp: api.now(),
										content: [
											{ type: "text", text: question },
											{
												type: "image",
												data: Buffer.from(loaded.bytes).toString("base64"),
												mimeType: loaded.mimeType,
											},
										],
									},
								],
							},
							{ signal: context.abortSignal },
						);
						if (reply.stopReason === "aborted") {
							context.abortSignal?.throwIfAborted();
							throw new Error("media: image analysis aborted");
						}
						if (reply.stopReason === "error") {
							throw new Error(`media: ${reply.errorMessage ?? "helper model failed"}`);
						}
						const answer = readModelText(reply.content);
						return { output: [{ type: "text", text: answer }], structuredOutput: { path, answer } };
					},
				}),
			},
			{
				switchName: "ask-video",
				tool: defineTool({
					name: ASK_VIDEO_TOOL,
					description: "Asks a multimodal Gemini model a question about a video file and returns text only.",
					parameters: obj({
						path: described(str({ min: 1, max: 2048 }), "Path to the video file on the session machine."),
						question: described(str({ min: 1, max: 4000 }), "Question to answer about the video."),
					}),
					structuredOutputSchema: obj({ path: str(), mimeType: str(), answer: str() }),
					replay: "safe",
					subject: ({ path }) => ({ path }),
					execute: async ({ path, question }, api, context) =>
						askBinaryMedia("video", path, question, api, context),
				}),
			},
			{
				switchName: "ask-audio",
				tool: defineTool({
					name: ASK_AUDIO_TOOL,
					description:
						"Asks a multimodal Gemini model a question or transcription request about an audio file and returns text only.",
					parameters: obj({
						path: described(str({ min: 1, max: 2048 }), "Path to the audio file on the session machine."),
						question: described(str({ min: 1, max: 4000 }), "Question or transcription request for the audio."),
					}),
					structuredOutputSchema: obj({ path: str(), mimeType: str(), answer: str() }),
					replay: "safe",
					subject: ({ path }) => ({ path }),
					execute: async ({ path, question }, api, context) =>
						askBinaryMedia("audio", path, question, api, context),
				}),
			},
		];

		const guarded: HarnessTool[] = candidates
			.filter(({ switchName }) => !disabled.includes(switchName))
			.map(({ tool }) => tool);

		const hasCodeMode = CODE_MODE_MEDIA_TOOLS.some((name) => !disabled.includes(name));

		return {
			...(hasCodeMode
				? {
						description:
							"Media understanding: helper-model image, video, and audio analysis on the session machine.",
						instructions:
							"Use `ask_image`, `ask_video`, or `ask_audio` for text-only analysis without adding raw media to main context.",
					}
				: {}),
			tools: guarded,
			again: againAll(
				againWhen([use.disabled], (off) => MEDIA_SWITCHES.filter((s) => off.includes(s)).join(",")),
				againWhen([use.imageModel], modelChoiceKey),
				againWhen([use.videoModel], modelChoiceKey),
				againWhen([use.audioModel], modelChoiceKey),
				againWhen([use.maxFileMB], (v) => v),
				againWhen([use.maxViewsPerImage], (v) => v),
			),
		};
	});
});
