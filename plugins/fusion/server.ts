// Server facet for powerpack.fusion: stores Fusion mode, tier mappings, and tool switches.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { cloneModelChoice } from "../../shared/model.ts";
import { inKindOrder, toggleDisabled } from "../../shared/switches.ts";
import {
	DEFAULT_FUSION_STRATEGY,
	FIRST_FUSION,
	FUSION_SWITCHES,
	FusionConfigKind,
	FusionState,
	type FusionSwitch,
} from "./contract.ts";
import { fusionPlugin } from "./plugin.ts";

// Value name `"state"` stays distinct from kind name `"config"` to avoid duplicate Chord service registration.
const ConfigValue = fusionPlugin.thingValue(FusionConfigKind, "state", {
	version: 1,
	schema: FusionState,
	empty: FIRST_FUSION,
});

export default defineFacet((host) => {
	thingServer(host, FusionConfigKind, {
		values: [ConfigValue],
		implement: ({ thing, self }) => {
			const config = ConfigValue.at(self, thing);
			return {
				disabled: () => self.derive([config.value], ([v]) => v.disabled),
				fusionEnabled: () => self.derive([config.value], ([v]) => v.fusionEnabled),
				strategy: () => self.derive([config.value], ([v]) => v.strategy ?? DEFAULT_FUSION_STRATEGY),
				tiers: () => self.derive([config.value], ([v]) => v.tiers),
				switchTool: async ({ tool, on }, ctx) => {
					let result: FusionSwitch[] = [];
					await config.update((current) => {
						const disabled = inKindOrder(toggleDisabled(current.disabled, tool, on), FUSION_SWITCHES);
						result = [...disabled];
						return {
							disabled,
							fusionEnabled: current.fusionEnabled,
							strategy: current.strategy ?? DEFAULT_FUSION_STRATEGY,
							tiers: {
								light: cloneModelChoice(current.tiers.light),
								medium: cloneModelChoice(current.tiers.medium),
								heavy: cloneModelChoice(current.tiers.heavy),
							},
						};
					}, ctx);
					return result;
				},
				configure: async ({ fusionEnabled, strategy, light, medium, heavy }, ctx) => {
					let result: FusionState = FIRST_FUSION;
					await config.update((current) => {
						// Copy plain JSON fields (never retain Chord draft proxies from `current` outside update()).
						result = {
							disabled: [...current.disabled],
							fusionEnabled: fusionEnabled ?? current.fusionEnabled,
							strategy: strategy ?? current.strategy ?? DEFAULT_FUSION_STRATEGY,
							tiers: {
								light: light === undefined ? cloneModelChoice(current.tiers.light) : cloneModelChoice(light),
								medium:
									medium === undefined ? cloneModelChoice(current.tiers.medium) : cloneModelChoice(medium),
								heavy: heavy === undefined ? cloneModelChoice(current.tiers.heavy) : cloneModelChoice(heavy),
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
					strategy: input.strategy ?? DEFAULT_FUSION_STRATEGY,
					tiers: {
						light: cloneModelChoice(input.tiers?.light ?? null),
						medium: cloneModelChoice(input.tiers?.medium ?? null),
						heavy: cloneModelChoice(input.tiers?.heavy ?? null),
					},
				},
				ctx,
			);
		},
	});
});
