// Shared contract for powerpack.fusion: Fusion mode toggle, model tiers, built-in profiles, and worktree tools.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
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
import { fusionPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const FUSION_TOOLS = ["profiles", "worktrees"] as const;
export const FusionTool = oneOf(...FUSION_TOOLS);
export type FusionTool = (typeof FUSION_TOOLS)[number];

export const FUSION_SWITCHES = FUSION_TOOLS;
export const FusionSwitch = FusionTool;
export type FusionSwitch = FusionTool;

export const Disabled = arr(FusionSwitch);

export const TierName = oneOf("light", "medium", "heavy");
export type TierName = Static<typeof TierName>;

export const ModelChoiceOrNull = union([ModelChoice, nul()]);
export type ModelChoiceOrNull = Static<typeof ModelChoiceOrNull>;

export const TierConfig = obj({
	light: ModelChoiceOrNull,
	medium: ModelChoiceOrNull,
	heavy: ModelChoiceOrNull,
});
export type TierConfig = Static<typeof TierConfig>;

export const FusionState = obj({
	disabled: Disabled,
	fusionEnabled: bool(),
	tiers: TierConfig,
});
export type FusionState = Static<typeof FusionState>;

export const FusionChange = obj({
	fusionEnabled: opt(bool()),
	light: opt(ModelChoiceOrNull),
	medium: opt(ModelChoiceOrNull),
	heavy: opt(ModelChoiceOrNull),
});
export type FusionChange = Static<typeof FusionChange>;

export const FIRST_FUSION: FusionState = {
	disabled: [],
	fusionEnabled: false,
	tiers: { light: null, medium: null, heavy: null },
};

export type BuiltinProfile = {
	readonly name: string;
	readonly tier: TierName;
	readonly description: string;
	readonly instructions: string;
	readonly tools: readonly string[] | null;
	readonly readOnly: boolean;
};

/** Built-in role profiles mapped onto Pi Roam's native subagent tool allowlists. */
export const BUILTIN_PROFILES: readonly BuiltinProfile[] = [
	{
		name: "sidekick",
		tier: "medium",
		description: "Primary implementer for decided code edits and narrow verification checks.",
		instructions:
			"Implement the assigned change cleanly, run narrow verification checks, and report exact modified files, commands run, and any changed assumptions.",
		tools: null,
		readOnly: false,
	},
	{
		name: "explore",
		tier: "medium",
		description: "Strictly read-only codebase investigation and architecture tracing.",
		instructions:
			"Investigate the codebase without editing files. Return concise findings with exact file paths, symbol names, and evidence.",
		tools: ["read"],
		readOnly: true,
	},
	{
		name: "reviewer",
		tier: "medium",
		description: "Strictly read-only review of code and diffs for correctness, regressions, and edge cases.",
		instructions:
			"Review the code critically without editing files. Report only concrete bugs, regression risks, or missing checks with file and line references.",
		tools: ["read"],
		readOnly: true,
	},
	{
		name: "worker",
		tier: "light",
		description: "Fast mechanical edits, documentation updates, and narrow scoped tests.",
		instructions:
			"Execute the specified mechanical edit or focused test exactly as requested. Avoid scope expansion and report concrete results.",
		tools: null,
		readOnly: false,
	},
	{
		name: "verifier",
		tier: "light",
		description: "Builds, test runs, and reproductions via shell; reports failures and concise evidence.",
		instructions:
			"Run the requested build, typecheck, lint, or test commands without modifying tracked files. Report pass/fail counts and exact failing diagnostics.",
		tools: ["read", "bash"],
		readOnly: false,
	},
	{
		name: "general-purpose",
		tier: "heavy",
		description: "Deep problem solving for complex debugging or architectural tasks.",
		instructions:
			"Handle the complex task end-to-end with thorough verification and return a concise structured summary of changes and checks.",
		tools: null,
		readOnly: false,
	},
];

export const FusionConfigKind = fusionPlugin.thing("config", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: {
		disabled: Disabled,
		fusionEnabled: bool(),
		tiers: TierConfig,
	},
	methods: {
		switchTool: method(obj({ tool: FusionSwitch, on: bool() }), Disabled),
		configure: method(FusionChange, FusionState),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["disabled", "fusionEnabled", "tiers"],
			atLeast: viewer,
		},
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({
		disabled: Disabled,
		fusionEnabled: opt(bool()),
		tiers: opt(TierConfig),
	}),
	seed: { name: "Fusion orchestration", input: { disabled: [], fusionEnabled: false } },
});

export type FusionConfigId = IdOf<typeof FusionConfigKind>;
export const FusionConfigId = str<FusionConfigId>();
