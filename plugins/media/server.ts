// Server facet for powerpack.media: stores per-workspace media tool switches, helper models, and caps.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { cloneModelChoice } from "../../shared/model.ts";
import { inKindOrder, toggleDisabled } from "../../shared/switches.ts";
import {
	DEFAULT_MAX_FILE_MB,
	DEFAULT_MAX_VIEWS_PER_IMAGE,
	FIRST_MEDIA,
	MEDIA_SWITCHES,
	MediaState,
	type MediaSwitch,
	MediaToolsKind,
	type MediaValues,
} from "./contract.ts";
import { mediaPlugin } from "./plugin.ts";

const SettingsValue = mediaPlugin.thingValue(MediaToolsKind, "settings", {
	version: 1,
	schema: MediaState,
	empty: FIRST_MEDIA,
});

export default defineFacet((host) => {
	thingServer(host, MediaToolsKind, {
		values: [SettingsValue],
		implement: ({ thing, self }) => {
			const settings = SettingsValue.at(self, thing);
			return {
				disabled: () => self.derive([settings.value], ([v]) => v.disabled),
				imageModel: () => self.derive([settings.value], ([v]) => v.imageModel),
				videoModel: () => self.derive([settings.value], ([v]) => v.videoModel),
				audioModel: () => self.derive([settings.value], ([v]) => v.audioModel),
				maxFileMB: () => self.derive([settings.value], ([v]) => v.maxFileMB),
				maxViewsPerImage: () => self.derive([settings.value], ([v]) => v.maxViewsPerImage),
				switchTool: async ({ tool, on }, ctx) => {
					let result: MediaSwitch[] = [];
					await settings.update((current) => {
						const disabled = inKindOrder(toggleDisabled(current.disabled, tool, on), MEDIA_SWITCHES);
						result = [...disabled];
						return { ...current, disabled };
					}, ctx);
					return result;
				},
				configure: async (changes, ctx) => {
					let result: MediaValues = {
						imageModel: null,
						videoModel: null,
						audioModel: null,
						maxFileMB: DEFAULT_MAX_FILE_MB,
						maxViewsPerImage: DEFAULT_MAX_VIEWS_PER_IMAGE,
					};
					await settings.update((current) => {
						const imageModel =
							changes.imageModel === undefined
								? cloneModelChoice(current.imageModel)
								: cloneModelChoice(changes.imageModel);
						const videoModel =
							changes.videoModel === undefined
								? cloneModelChoice(current.videoModel)
								: cloneModelChoice(changes.videoModel);
						const audioModel =
							changes.audioModel === undefined
								? cloneModelChoice(current.audioModel)
								: cloneModelChoice(changes.audioModel);
						const maxFileMB = changes.maxFileMB ?? current.maxFileMB;
						const maxViewsPerImage = changes.maxViewsPerImage ?? current.maxViewsPerImage;
						result = { imageModel, videoModel, audioModel, maxFileMB, maxViewsPerImage };
						return {
							disabled: [...current.disabled],
							imageModel,
							videoModel,
							audioModel,
							maxFileMB,
							maxViewsPerImage,
						};
					}, ctx);
					return result;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValue.start(
				thing,
				{
					disabled: inKindOrder(input.disabled, MEDIA_SWITCHES),
					imageModel: cloneModelChoice(input.imageModel ?? null),
					videoModel: cloneModelChoice(input.videoModel ?? null),
					audioModel: cloneModelChoice(input.audioModel ?? null),
					maxFileMB: input.maxFileMB ?? DEFAULT_MAX_FILE_MB,
					maxViewsPerImage: input.maxViewsPerImage ?? DEFAULT_MAX_VIEWS_PER_IMAGE,
				},
				ctx,
			);
		},
	});
});
