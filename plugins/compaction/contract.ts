// Shared contract for powerpack.compaction: per-workspace structured compaction settings.

import {
	admin,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	opt,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { compactionPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const DEFAULT_RESERVE_TOKENS = 16_384;
export const DEFAULT_KEEP_RECENT_TOKENS = 20_000;
export const DEFAULT_BACKGROUND_TOKENS = 32_768;
export const DEFAULT_USER_MESSAGE_TOKENS = 6_000;

export const TokenCount = int({ min: 0, max: 1_000_000 });
export const CustomModelOrNull = union([ModelChoice, nul()]);
export type CustomModelOrNull = Static<typeof CustomModelOrNull>;

export const COMPACTION_FIELDS = {
	enabled: opt(bool()),
	autoEnabled: opt(bool()),
	reserveTokens: opt(TokenCount),
	keepRecentTokens: opt(TokenCount),
	backgroundTokens: opt(TokenCount),
	maxUserMessageTokens: opt(TokenCount),
	customModel: opt(CustomModelOrNull),
};

export const CompactionChange = obj(COMPACTION_FIELDS);

export const CompactionConfig = obj({
	enabled: bool(),
	autoEnabled: bool(),
	reserveTokens: TokenCount,
	keepRecentTokens: TokenCount,
	backgroundTokens: TokenCount,
	maxUserMessageTokens: opt(TokenCount),
	customModel: CustomModelOrNull,
});
export type CompactionConfig = Static<typeof CompactionConfig>;

export const FIRST_COMPACTION: CompactionConfig = {
	enabled: true,
	autoEnabled: true,
	reserveTokens: DEFAULT_RESERVE_TOKENS,
	keepRecentTokens: DEFAULT_KEEP_RECENT_TOKENS,
	backgroundTokens: DEFAULT_BACKGROUND_TOKENS,
	maxUserMessageTokens: DEFAULT_USER_MESSAGE_TOKENS,
	customModel: null,
};

/**
 * Per-workspace configuration for Smart compaction (`powerpack.compaction.settings`).
 */
export const CompactionSettingsKind = compactionPlugin.thing("settings", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: {
		config: CompactionConfig,
	},
	methods: {
		configure: method(CompactionChange, CompactionConfig),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["config"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj(COMPACTION_FIELDS),
	seed: { name: "Smart compaction", input: {} },
});

export type CompactionSettingsId = IdOf<typeof CompactionSettingsKind>;
export const CompactionSettingsId = str<CompactionSettingsId>();
