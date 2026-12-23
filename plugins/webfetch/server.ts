// Server facet for powerpack.webfetch: stores per-place switches and limits with thingValue.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { inKindOrder, toggleDisabled } from "../../shared/switches.ts";
import {
	DEFAULT_MAX_BYTES,
	DEFAULT_TIMEOUT_SECONDS,
	FIRST_WEBFETCH,
	WEBFETCH_SWITCHES,
	WebFetchState,
	type WebFetchSwitch,
	WebFetchToolsKind,
	type WebFetchValues,
} from "./contract.ts";
import { webfetchPlugin } from "./plugin.ts";

const SettingsValue = webfetchPlugin.thingValue(WebFetchToolsKind, "settings", {
	version: 1,
	schema: WebFetchState,
	empty: FIRST_WEBFETCH,
});

export default defineFacet((host) => {
	thingServer(host, WebFetchToolsKind, {
		values: [SettingsValue],
		implement: ({ thing, self }) => {
			const settings = SettingsValue.at(self, thing);
			return {
				disabled: () => self.derive([settings.value], ([v]) => v.disabled),
				allowPrivate: () => self.derive([settings.value], ([v]) => v.allowPrivate),
				timeoutSeconds: () => self.derive([settings.value], ([v]) => v.timeoutSeconds),
				maxBytes: () => self.derive([settings.value], ([v]) => v.maxBytes),
				switchTool: async ({ tool, on }, ctx) => {
					let result: WebFetchSwitch[] = [];
					await settings.update((current) => {
						const disabled = inKindOrder(toggleDisabled(current.disabled, tool, on), WEBFETCH_SWITCHES);
						result = [...disabled];
						return { ...current, disabled };
					}, ctx);
					return result;
				},
				configure: async ({ allowPrivate, timeoutSeconds, maxBytes }, ctx) => {
					let result: WebFetchValues = {
						allowPrivate: FIRST_WEBFETCH.allowPrivate,
						timeoutSeconds: FIRST_WEBFETCH.timeoutSeconds,
						maxBytes: FIRST_WEBFETCH.maxBytes,
					};
					await settings.update((current) => {
						const next = {
							...current,
							allowPrivate: allowPrivate ?? current.allowPrivate,
							timeoutSeconds: timeoutSeconds ?? current.timeoutSeconds,
							maxBytes: maxBytes ?? current.maxBytes,
						};
						result = {
							allowPrivate: next.allowPrivate,
							timeoutSeconds: next.timeoutSeconds,
							maxBytes: next.maxBytes,
						};
						return next;
					}, ctx);
					return result;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValue.start(
				thing,
				{
					disabled: inKindOrder(input.disabled, WEBFETCH_SWITCHES),
					allowPrivate: input.allowPrivate ?? false,
					timeoutSeconds: input.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS,
					maxBytes: input.maxBytes ?? DEFAULT_MAX_BYTES,
				},
				ctx,
			);
		},
	});
});
