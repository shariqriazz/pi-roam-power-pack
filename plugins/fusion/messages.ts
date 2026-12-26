// English UI and refusal texts for Fusion orchestration.

import { fusionPlugin } from "./plugin.ts";

export const messages = fusionPlugin.messages({
	en: {
		kindTitle: "Fusion orchestration",
		tickRead: "View settings",
		tickUse: "Use Fusion tools",
		tickEdit: "Edit settings",
		toolsNote:
			"Layers named subagent profiles, model tiers, opt-in Fusion delegation, and git worktree isolation over Pi Roam's native subagents.",
		toolsHidden: "Disabled here: agents here and below get no Fusion orchestration tools.",
		fusionModeLabel: "Enable Fusion mode",
		fusionModeLine:
			"Opt in to role-based orchestration (sidekick, explore, reviewer, worker, verifier) using the strategy and tiers below.",
		strategyHeading: "Orchestration strategy",
		strategyCascade: "Cascade (recommended)",
		strategyCascadeLine:
			"Lead investigates, builds, and tests in its warm context; sidekick for parallel parts or stuck recovery; bounded reviewer.",
		strategyDelegate: "Delegate",
		strategyDelegateLine:
			"Lead hands settled implementation and narrow checks to sidekick; best when child tiers cost less than the lead.",
		toolProfiles: "Profile & tier tools",
		toolProfilesLine: "Inspect profiles and resolve spawn parameters for native subagents.",
		toolWorktrees: "Git worktree isolation",
		toolWorktreesLine: "Create, inspect, apply, and discard isolated git worktrees on the session machine.",
		lightTierHeading: "Light tier model",
		mediumTierHeading: "Medium tier model",
		heavyTierHeading: "Heavy tier model",
		tiersNote: "Leave any tier unset to inherit the active session model when spawning subagents.",
		cardWorktreeCreate: (name: string) => `Created worktree ${name}`,
		cardWorktreeInspect: "Inspected worktree",
		cardWorktreeApply: "Applied worktree changes",
		cardWorktreeDiscard: "Discarded worktree",
		cardProfiles: "Listed Fusion profiles",
		cardResolveProfile: (profile: string) => `Resolved ${profile} profile`,
		cardResolveProfileFallback: "Resolved Fusion profile",
	},
});
