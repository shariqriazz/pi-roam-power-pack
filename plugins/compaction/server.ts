// Server facet for powerpack.compaction: stores per-workspace compaction policy in a thingValue.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	CompactionConfig,
	CompactionSettingsKind,
	DEFAULT_BACKGROUND_TOKENS,
	DEFAULT_KEEP_RECENT_TOKENS,
	DEFAULT_RESERVE_TOKENS,
	FIRST_COMPACTION,
} from "./contract.ts";
import { compactionPlugin } from "./plugin.ts";

const ConfigValue = compactionPlugin.thingValue(CompactionSettingsKind, "config", {
	version: 1,
	schema: CompactionConfig,
	empty: FIRST_COMPACTION,
});

function cloneModel(choice: ModelChoice | null): ModelChoice | null {
	return choice === null ? null : { provider: choice.provider, model: choice.model, thinking: choice.thinking };
}

export default defineFacet((host) => {
	thingServer(host, CompactionSettingsKind, {
		values: [ConfigValue],
		implement: ({ thing, self }) => {
			const config = ConfigValue.at(self, thing);
			return {
				config: () => config.value,
				configure: async (changes, ctx) => {
					let result: CompactionConfig = FIRST_COMPACTION;
					await config.update((current) => {
						const nextModel =
							changes.customModel === undefined
								? cloneModel(current.customModel)
								: cloneModel(changes.customModel);
						result = {
							enabled: changes.enabled ?? current.enabled,
							autoEnabled: changes.autoEnabled ?? current.autoEnabled,
							reserveTokens: changes.reserveTokens ?? current.reserveTokens,
							keepRecentTokens: changes.keepRecentTokens ?? current.keepRecentTokens,
							backgroundTokens: changes.backgroundTokens ?? current.backgroundTokens,
							customModel: nextModel,
						};
						return result;
					}, ctx);
					return result;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await ConfigValue.start(
				thing,
				{
					enabled: input.enabled ?? true,
					autoEnabled: input.autoEnabled ?? true,
					reserveTokens: input.reserveTokens ?? DEFAULT_RESERVE_TOKENS,
					keepRecentTokens: input.keepRecentTokens ?? DEFAULT_KEEP_RECENT_TOKENS,
					backgroundTokens: input.backgroundTokens ?? DEFAULT_BACKGROUND_TOKENS,
					customModel: cloneModel(input.customModel ?? null),
				},
				ctx,
			);
		},
	});
});
