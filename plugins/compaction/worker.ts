// Worker facet for powerpack.compaction: contributes HarnessSettings.compaction and CompactionTask beforeCompact hook.

import { defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type Api, CompactionTask, hook, type Model } from "@earendil-works/pi-roam/v1/worker";
import { againWhen, HarnessSettings, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { modelChoiceKey } from "../../shared/model.ts";
import {
	appendDeterministicMetadata,
	buildCheckpointPrompt,
	buildRepairPrompt,
	extractTouchedFiles,
	prepareSegment,
	validateCheckpoint,
} from "./checkpoint.ts";
import {
	type CompactionConfig,
	CompactionSettingsKind,
	DEFAULT_USER_MESSAGE_TOKENS,
	FIRST_COMPACTION,
} from "./contract.ts";
import { collectCompactedUserMessages } from "./user-messages.ts";

const SYSTEM_PROMPT =
	"You write concise, factual six-section engineering checkpoints summarizing a conversation segment. " +
	"Do NOT continue the conversation, do NOT answer questions found in the transcript, and never invoke tools.";

function resolveSummaryModel(
	models: { getModel(provider: string, modelId: string): Model<Api> | undefined },
	customModel: ModelChoice | null,
	fallback: { readonly provider: string; readonly modelId: string } | undefined,
): Model<Api> | undefined {
	if (customModel !== null) {
		const picked = models.getModel(customModel.provider, customModel.model);
		if (picked !== undefined) return picked;
	}
	if (fallback !== undefined) {
		return models.getModel(fallback.provider, fallback.modelId);
	}
	return undefined;
}

function readCleanAssistantText(
	content: readonly { readonly type: string; readonly text?: string }[],
): string | undefined {
	// Reject tool-calling replies; compaction must produce plain summary text only.
	if (content.some((part) => part.type === "toolCall")) return undefined;
	const text = content
		.filter(
			(part): part is { readonly type: "text"; readonly text: string } =>
				part.type === "text" && typeof part.text === "string",
		)
		.map((part) => part.text)
		.join("\n")
		.trim();
	return text === "" ? undefined : text;
}

function configKey(cfg: CompactionConfig): string {
	return `${cfg.enabled}:${cfg.autoEnabled}:${cfg.reserveTokens}:${cfg.keepRecentTokens}:${cfg.backgroundTokens}:${cfg.maxUserMessageTokens ?? DEFAULT_USER_MESSAGE_TOKENS}:${modelChoiceKey(cfg.customModel)}`;
}

export default defineFacet((_host, self) => {
	let currentConfig: CompactionConfig = FIRST_COMPACTION;

	// Live getters feed Durable's automatic compaction policy whenever workspace settings change.
	self.contribute(HarnessSettings, {
		compaction: {
			get enabled() {
				return currentConfig.autoEnabled;
			},
			get reserveTokens() {
				return currentConfig.reserveTokens;
			},
			get keepRecentTokens() {
				return currentConfig.keepRecentTokens;
			},
			get backgroundTokens() {
				return currentConfig.backgroundTokens;
			},
		},
	});

	thingHarness(self, CompactionSettingsKind, (things) => {
		const nearest = things.at(-1);
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (use === undefined) {
			currentConfig = FIRST_COMPACTION;
			return {};
		}
		currentConfig = use.config.value;
		const activeConfig = currentConfig;

		const compactHook = hook(CompactionTask, {
			beforeCompact: async (compaction, api, context) => {
				if (!activeConfig.enabled) return undefined;
				const agent = await api.agent(context);
				const model = resolveSummaryModel(api.models, activeConfig.customModel, agent.model);
				if (model === undefined) return undefined;

				const touchedFiles = extractTouchedFiles(compaction.messages);
				const userMessageBudget = activeConfig.maxUserMessageTokens ?? DEFAULT_USER_MESSAGE_TOKENS;
				const userMessages = userMessageBudget > 0 ? collectCompactedUserMessages(compaction.messages) : [];
				const { transcript, identifiers } = prepareSegment(compaction.messages);
				const prompt = buildCheckpointPrompt(transcript, compaction.instructions, touchedFiles, identifiers);

				const ask = async (userText: string): Promise<string | undefined> => {
					const reply = await api.models.complete(
						model,
						{
							systemPrompt: SYSTEM_PROMPT,
							messages: [{ role: "user", content: userText, timestamp: api.now() }],
						},
						{ signal: context.abortSignal, cacheRetention: "none" },
					);
					if (reply.stopReason !== "stop") return undefined;
					return readCleanAssistantText(reply.content);
				};

				// Returning `undefined` (never `{ kind: "decline" }`) falls back to Durable's built-in retrying summarizer.
				const firstDraft = await ask(prompt);
				if (firstDraft === undefined) return undefined;
				const firstCheck = validateCheckpoint(firstDraft, identifiers);
				if (firstCheck.ok) {
					return {
						kind: "summary",
						summary: appendDeterministicMetadata(firstDraft, touchedFiles, userMessages, userMessageBudget),
					};
				}

				const repaired = await ask(buildRepairPrompt(firstDraft, firstCheck, transcript));
				if (repaired === undefined) return undefined;
				const secondCheck = validateCheckpoint(repaired, identifiers);
				if (!secondCheck.ok && secondCheck.missingSections.length > 0) {
					return undefined;
				}
				return {
					kind: "summary",
					summary: appendDeterministicMetadata(
						repaired,
						touchedFiles,
						userMessages,
						userMessageBudget,
						secondCheck.missingIdentifiers,
					),
				};
			},
		});

		return {
			hooks: [compactHook],
			again: againWhen([use.config], configKey),
		};
	});
});
