// Shared contract for powerpack.media: per-workspace media tool switches, helper models, and caps.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { mediaPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const MEDIA_TOOLS = ["view-image", "ask-image", "ask-video", "ask-audio"] as const;
export const MediaTool = oneOf(...MEDIA_TOOLS);
export type MediaTool = (typeof MEDIA_TOOLS)[number];

export const MEDIA_SWITCHES = MEDIA_TOOLS;
export const MediaSwitch = MediaTool;
export type MediaSwitch = MediaTool;

export const Disabled = arr(MediaSwitch);
export const ModelChoiceOrNull = union([ModelChoice, nul()]);
export type ModelChoiceOrNull = Static<typeof ModelChoiceOrNull>;

export const DEFAULT_MAX_FILE_MB = 20;
export const DEFAULT_MAX_VIEWS_PER_IMAGE = 3;

export const MaxFileMB = int({ min: 1, max: 100 });
export const MaxViewsPerImage = int({ min: 0, max: 50 });

export const MEDIA_CONFIG_FIELDS = {
	imageModel: opt(ModelChoiceOrNull),
	videoModel: opt(ModelChoiceOrNull),
	audioModel: opt(ModelChoiceOrNull),
	maxFileMB: opt(MaxFileMB),
	maxViewsPerImage: opt(MaxViewsPerImage),
};

export const MediaChange = obj(MEDIA_CONFIG_FIELDS);

export const MediaValues = obj({
	imageModel: ModelChoiceOrNull,
	videoModel: ModelChoiceOrNull,
	audioModel: ModelChoiceOrNull,
	maxFileMB: MaxFileMB,
	maxViewsPerImage: MaxViewsPerImage,
});
export type MediaValues = Static<typeof MediaValues>;

export const MediaState = obj({
	disabled: Disabled,
	imageModel: ModelChoiceOrNull,
	videoModel: ModelChoiceOrNull,
	audioModel: ModelChoiceOrNull,
	maxFileMB: MaxFileMB,
	maxViewsPerImage: MaxViewsPerImage,
});
export type MediaState = Static<typeof MediaState>;

/** All four media tools start disabled by default so unused capabilities never clutter prompts. */
export const FIRST_MEDIA: MediaState = {
	disabled: [...MEDIA_TOOLS],
	imageModel: null,
	videoModel: null,
	audioModel: null,
	maxFileMB: DEFAULT_MAX_FILE_MB,
	maxViewsPerImage: DEFAULT_MAX_VIEWS_PER_IMAGE,
};

export const MediaToolsKind = mediaPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: {
		disabled: Disabled,
		imageModel: ModelChoiceOrNull,
		videoModel: ModelChoiceOrNull,
		audioModel: ModelChoiceOrNull,
		maxFileMB: int(),
		maxViewsPerImage: int(),
	},
	methods: {
		switchTool: method(obj({ tool: MediaSwitch, on: bool() }), Disabled),
		configure: method(MediaChange, MediaValues),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["disabled", "imageModel", "videoModel", "audioModel", "maxFileMB", "maxViewsPerImage"],
			atLeast: viewer,
		},
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled, ...MEDIA_CONFIG_FIELDS }),
	seed: { name: "Media understanding", input: { disabled: [...MEDIA_TOOLS] } },
});

export type MediaToolsId = IdOf<typeof MediaToolsKind>;
export const MediaToolsId = str<MediaToolsId>();
