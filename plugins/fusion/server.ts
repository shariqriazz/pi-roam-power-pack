// Server facet for powerpack.fusion: stores Fusion mode, tier mappings, and tool switches.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { inKindOrder, toggleDisabled } from "../../shared/switches.ts";
import { FIRST_FUSION, FUSION_SWITCHES, FusionConfigKind, FusionState, type FusionSwitch } from "./contract.ts";
import { fusionPlugin } from "./plugin.ts";

const ConfigValue = fusionPlugin.thingValue(FusionConfigKind, "state", {
	version: 1,
	schema: FusionState,
	empty: FIRST_FUSION,
});

function cloneModel(choice: ModelChoice | null): ModelChoice | null {
	return choice === null ? null : { provider: choice.provider, model: choice.model, thinking: choice.thinking };
}

export default defineFacet((host) => {
	thingServer(host, FusionConfigKind, {
		values: [ConfigValue],
		implement: ({ thing, self }) => {
			const config = ConfigValue.at(self, thing);
			return {
				disabled: () => self.derive([config.value], ([v]) => v.disabled),
				fusionEnabled: () => self.derive([config.value], ([v]) => v.fusionEnabled),
				tiers: () => self.derive([config.value], ([v]) => v.tiers),
				switchTool: async ({ tool, on }, ctx) => {
					let result: FusionSwitch[] = [];
					await config.update((current) => {
						const disabled = inKindOrder(toggleDisabled(current.disabled, tool, on), FUSION_SWITCHES);
						result = [...disabled];
						return {
							disabled,
							fusionEnabled: current.fusionEnabled,
							tiers: {
								light: cloneModel(current.tiers.light),
								medium: cloneModel(current.tiers.medium),
								heavy: cloneModel(current.tiers.heavy),
							},
						};
					}, ctx);
					return result;
				},
				configure: async ({ fusionEnabled, light, medium, heavy }, ctx) => {
					let result: FusionState = FIRST_FUSION;
					await config.update((current) => {
						// Copy plain JSON fields (never retain Chord draft proxies from `current` outside update()).
						result = {
							disabled: [...current.disabled],
							fusionEnabled: fusionEnabled ?? current.fusionEnabled,
							tiers: {
								light: light === undefined ? cloneModel(current.tiers.light) : cloneModel(light),
								medium: medium === undefined ? cloneModel(current.tiers.medium) : cloneModel(medium),
								heavy: heavy === undefined ? cloneModel(current.tiers.heavy) : cloneModel(heavy),
							},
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
					disabled: inKindOrder(input.disabled, FUSION_SWITCHES),
					fusionEnabled: input.fusionEnabled ?? false,
					tiers: {
						light: cloneModel(input.tiers?.light ?? null),
						medium: cloneModel(input.tiers?.medium ?? null),
						heavy: cloneModel(input.tiers?.heavy ?? null),
					},
				},
				ctx,
			);
		},
	});
});
