// Worker facet for powerpack.fusion: profile/tier resolution, worktree isolation tools, and Fusion prompt section.

import {
	agentTool,
	arr,
	bool,
	defineFacet,
	described,
	forbidden,
	int,
	nul,
	obj,
	oneOf,
	opt,
	str,
	union,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { section } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	answered,
	type CodeModeTool,
	defineTool,
	type HarnessTool,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { modelChoiceKey } from "../../shared/model.ts";
import { waitSettled } from "../../shared/switch-guard.ts";
import {
	BUILTIN_PROFILES,
	FUSION_SWITCHES,
	type FusionConfigId,
	FusionConfigKind,
	FusionStrategy,
	type FusionSwitch,
	type FusionTool,
	type TierConfig,
	TierName,
} from "./contract.ts";
import { extractJsonValue, validateJsonSchema } from "./schema.ts";
import { applyWorktreeChanges, createIsolatedWorktree, discardWorktree, inspectWorktree } from "./worktrees.ts";

const PROFILES_TOOL = agentTool(FusionConfigKind.name, "profiles");
const RESOLVE_TOOL = agentTool(FusionConfigKind.name, "resolve-profile");
const VALIDATE_OUTPUT_TOOL = agentTool(FusionConfigKind.name, "validate-output");
const WT_CREATE_TOOL = agentTool(FusionConfigKind.name, "worktree-create");
const WT_INSPECT_TOOL = agentTool(FusionConfigKind.name, "worktree-inspect");
const WT_APPLY_TOOL = agentTool(FusionConfigKind.name, "worktree-apply");
const WT_DISCARD_TOOL = agentTool(FusionConfigKind.name, "worktree-discard");

function formatTierChoice(choice: TierConfig[keyof TierConfig]): string {
	return choice === null ? "(inherit)" : `${choice.model} (${choice.thinking})`;
}

/** Short, cache-stable lead guidance determined solely by strategy, tiers, and enabled tools. */
export function renderFusionPrompt(
	strategy: FusionStrategy,
	tiers: TierConfig,
	disabled: readonly FusionSwitch[],
): string {
	const hasProfiles = !disabled.includes("profiles");
	const hasWorktrees = !disabled.includes("worktrees");
	const strategyLines =
		strategy === "cascade"
			? [
					"Fusion orchestration mode (cascade strategy) is enabled for this workspace. You are the lead and own the result:",
					"- Investigate, design, implement, and test in this warm session; a child starts cold and re-reads what you know.",
					"- Use `sidekick` for a self-contained part that can run in parallel while you work on another, or when stuck after two failed fixes for the same problem (pass the evidence and what you ruled out).",
					"- Before reporting a change that is large, risky, or has requirements your checks don't cover, run `reviewer` once with the user's request quoted and the diff; confirm findings yourself before acting, fix real defects in one batch, and skip review for small or fully tested changes.",
				]
			: [
					"Fusion orchestration mode (delegate strategy) is enabled for this workspace. You are the lead and own intent, design, security, and final approval:",
					"- Once the design is settled, hand the whole implementation and its narrow checks to `sidekick` in one go; keep trivial edits and live diagnosis yourself.",
					"- For a large or risky change, run `reviewer` once with the user's request quoted and the diff; confirm findings yourself before acting.",
				];
	const lines = [
		...strategyLines,
		"- Author and verify anything where a wrong result looks plausible instead of failing (metrics, data analysis, shared queries, evaluation/scoring logic); a child may gather evidence.",
		`- Tiers: light=${formatTierChoice(tiers.light)}, medium=${formatTierChoice(tiers.medium)}, heavy=${formatTierChoice(tiers.heavy)}`,
		"- Profiles: `sidekick` (medium, edits + narrow checks), `explore` (medium, read-only tracing), `reviewer` (medium, read-only requirement/defect review), `worker` (light, mechanical edits/docs), `verifier` (light, builds/tests), `general-purpose` (heavy, complex debugging).",
	];
	if (hasProfiles) {
		lines.push(
			"- Call `powerpack__fusion__config__resolve_profile({ profile, task })` to get the exact `model`, `tools`, and `task` for `pi__subagents__tools__spawn`.",
		);
	}
	if (hasWorktrees) {
		lines.push(
			"- When spawning parallel writers, call `powerpack__fusion__config__worktree_create` first and pass its `path` as the subagent's `location.folder`.",
		);
	}
	return lines.join("\n");
}

function tierKey(t: TierConfig): string {
	return `${modelChoiceKey(t.light)}|${modelChoiceKey(t.medium)}|${modelChoiceKey(t.heavy)}`;
}

export default defineFacet((_host, self) => {
	let nearestNow: FusionConfigId | undefined;
	const inEffect = (thing: FusionConfigId) => thing === nearestNow;

	thingHarness(self, FusionConfigKind, (things) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};

		const disabled = use.disabled.value;
		const fusionEnabled = use.fusionEnabled.value;
		const strategy = use.strategy.value;
		const tiers = use.tiers.value;

		const candidates: readonly { readonly switchName: FusionTool; readonly tool: CodeModeTool }[] = [
			{
				switchName: "profiles",
				tool: defineTool({
					name: PROFILES_TOOL,
					description: "Lists Fusion mode state, active strategy, configured model tiers, and all role profiles.",
					parameters: obj({}),
					structuredOutputSchema: obj({
						fusionEnabled: bool(),
						strategy: FusionStrategy,
						tiers: obj({
							light: union([ModelChoice, nul()]),
							medium: union([ModelChoice, nul()]),
							heavy: union([ModelChoice, nul()]),
						}),
						profiles: arr(
							obj({
								name: str(),
								tier: TierName,
								model: union([ModelChoice, nul()]),
								description: str(),
								readOnly: bool(),
								tools: union([arr(str()), nul()]),
							}),
						),
					}),
					replay: "safe",
					execute: async () =>
						answered({
							fusionEnabled,
							strategy,
							tiers,
							profiles: BUILTIN_PROFILES.map((p) => ({
								name: p.name,
								tier: p.tier,
								model: tiers[p.tier],
								description: p.description,
								readOnly: p.readOnly,
								tools: p.tools === null ? null : [...p.tools],
							})),
						}),
				}),
			},
			{
				switchName: "profiles",
				tool: defineTool({
					name: RESOLVE_TOOL,
					description:
						"Resolves a Fusion role profile and task into spawn parameters (`model`, `tools`, `task`) directly compatible with `pi__subagents__tools__spawn`. Pass optional `schemaJson` (JSON Schema string) to require structured JSON output.",
					parameters: obj({
						profile: described(
							oneOf("sidekick", "explore", "reviewer", "worker", "verifier", "general-purpose"),
							"Built-in Fusion role profile name.",
						),
						task: described(str({ min: 1, max: 16_000 }), "Concrete task assignment for the subagent."),
						schemaJson: opt(
							described(
								str({ min: 2, max: 32_000 }),
								"Optional JSON Schema string requiring the subagent to reply with matching JSON only.",
							),
						),
					}),
					structuredOutputSchema: obj({
						profile: str(),
						tier: TierName,
						model: union([ModelChoice, nul()]),
						tools: union([arr(str()), nul()]),
						task: str(),
					}),
					replay: "safe",
					execute: async ({ profile, task, schemaJson }) => {
						const found = BUILTIN_PROFILES.find((p) => p.name === profile)!;
						let schemaBlock = "";
						if (schemaJson !== undefined && schemaJson.trim() !== "") {
							const parsed = JSON.parse(schemaJson) as unknown;
							schemaBlock = `\n\nReturn ONLY a single valid JSON value matching this JSON Schema (no surrounding prose):\n\`\`\`json\n${JSON.stringify(parsed, null, 2)}\n\`\`\``;
						}
						return answered({
							profile: found.name,
							tier: found.tier,
							model: tiers[found.tier],
							tools: found.tools === null ? null : [...found.tools],
							task: `[Role: ${found.name}]\n${found.instructions}\n\nTask:\n${task}${schemaBlock}`,
						});
					},
				}),
			},
			{
				switchName: "profiles",
				tool: defineTool({
					name: VALIDATE_OUTPUT_TOOL,
					description:
						"Parses and validates a subagent's text output against a JSON Schema string (ideal for Code Mode fan-out loops over `pi__subagents__tools__spawn`). Returns parsed JSON when valid or exact errors plus a ready-to-send repair prompt.",
					parameters: obj({
						output: described(str({ max: 200_000 }), "Raw final text returned by the subagent."),
						schemaJson: described(str({ min: 2, max: 32_000 }), "JSON Schema string the output must satisfy."),
					}),
					structuredOutputSchema: obj({
						valid: bool(),
						dataJson: union([str(), nul()]),
						errors: arr(str()),
						repairPrompt: union([str(), nul()]),
					}),
					replay: "safe",
					execute: async ({ output, schemaJson }) => {
						const schema = JSON.parse(schemaJson) as Record<string, unknown>;
						const parsed = extractJsonValue(output);
						if (!parsed.ok) {
							const errors = [parsed.error];
							return answered({
								valid: false,
								dataJson: null,
								errors,
								repairPrompt: `Your previous response did not match the required JSON Schema:\n- ${parsed.error}\n\nReturn ONLY a valid JSON value matching the schema.`,
							});
						}
						const errors = validateJsonSchema(parsed.value, schema);
						if (errors.length > 0) {
							return answered({
								valid: false,
								dataJson: null,
								errors,
								repairPrompt: `Your previous response did not match the required JSON Schema:\n${errors.map((e) => `- ${e}`).join("\n")}\n\nReturn ONLY a valid JSON value matching the schema.`,
							});
						}
						return answered({
							valid: true,
							dataJson: JSON.stringify(parsed.value),
							errors: [],
							repairPrompt: null,
						});
					},
				}),
			},
			{
				switchName: "worktrees",
				tool: defineTool({
					name: WT_CREATE_TOOL,
					description:
						"Creates an isolated git branch and worktree outside the primary checkout (snapshots uncommitted edits into the worktree baseline on a dirty checkout). Pass the returned `path` as a subagent's `location.folder`.",
					parameters: obj({
						name: described(str({ min: 1, max: 60 }), "Short label for the worktree and branch."),
						baseRef: opt(described(str({ min: 1, max: 200 }), "Git ref to branch from (default: HEAD).")),
					}),
					structuredOutputSchema: obj({ path: str(), branch: str(), baseCommit: str(), fromDirtySource: bool() }),
					scope: "main",
					subject: ({ name }) => ({ name }),
					execute: async ({ name, baseRef }, api, context) => {
						const env = api.env;
						if (env === undefined) throw new Error("fusion: no machine environment is available");
						return answered(await createIsolatedWorktree(env, name, baseRef, context));
					},
				}),
			},
			{
				switchName: "worktrees",
				tool: defineTool({
					name: WT_INSPECT_TOOL,
					description: "Inspects status, commits ahead, and diff stat of an isolated git worktree.",
					parameters: obj({
						path: described(str({ min: 1, max: 2048 }), "Path returned by `worktree_create`."),
					}),
					structuredOutputSchema: obj({
						path: str(),
						branch: str(),
						status: str(),
						commitsAhead: int(),
						diffStat: str(),
					}),
					replay: "safe",
					execute: async ({ path }, api, context) => {
						const env = api.env;
						if (env === undefined) throw new Error("fusion: no machine environment is available");
						return answered(await inspectWorktree(env, path, context));
					},
				}),
			},
			{
				switchName: "worktrees",
				tool: defineTool({
					name: WT_APPLY_TOOL,
					description:
						"Applies changes from an isolated worktree back to the primary checkout via `patch`, `cherry-pick`, or `merge`.",
					parameters: obj({
						path: described(str({ min: 1, max: 2048 }), "Path returned by `worktree_create`."),
						mode: described(oneOf("patch", "cherry-pick", "merge"), "Integration strategy."),
					}),
					structuredOutputSchema: obj({ applied: bool(), summary: str() }),
					scope: "main",
					execute: async ({ path, mode }, api, context) => {
						const env = api.env;
						if (env === undefined) throw new Error("fusion: no machine environment is available");
						return answered(await applyWorktreeChanges(env, path, mode, context));
					},
				}),
			},
			{
				switchName: "worktrees",
				tool: defineTool({
					name: WT_DISCARD_TOOL,
					description: "Removes a Fusion-managed isolated worktree and deletes its temporary `fusion/` branch.",
					parameters: obj({
						path: described(str({ min: 1, max: 2048 }), "Path returned by `worktree_create`."),
						force: opt(described(bool(), "Force removal even with uncommitted changes (default: false).")),
					}),
					structuredOutputSchema: obj({ removed: bool(), branchDeleted: bool() }),
					scope: "main",
					execute: async ({ path, force }, api, context) => {
						const env = api.env;
						if (env === undefined) throw new Error("fusion: no machine environment is available");
						return answered(await discardWorktree(env, path, force ?? false, context));
					},
				}),
			},
		];

		const guarded: HarnessTool[] = candidates
			.filter(({ switchName }) => !disabled.includes(switchName))
			.map(({ switchName, tool }) => ({
				...tool,
				execute: async (args, api, context) => {
					if (nearest.ref.state.value.kind === "loading") await waitSettled(nearest.ref.state, context);
					if (!inEffect(nearest.thing)) throw forbidden(`fusion: ${tool.name} is no longer in effect here`);
					const nowUse = nearest.ref.state.value.kind === "live" ? withTicks(nearest.ref, "use") : undefined;
					if (nowUse === undefined) throw forbidden(`fusion: ${tool.name} is not granted here`);
					if (nowUse.disabled.value.includes(switchName)) {
						throw forbidden(`fusion: ${tool.name} is switched off here`);
					}
					return tool.execute(args, api, context);
				},
			}));

		const promptSection = section("powerpack-fusion", () =>
			fusionEnabled ? renderFusionPrompt(strategy, tiers, disabled) : undefined,
		);

		return {
			...(guarded.length > 0
				? {
						description:
							"Fusion orchestration: role profiles, model tiers, and git worktree isolation for native subagents.",
						instructions:
							"Call `profiles` or `resolve_profile` to map role profiles onto `pi__subagents__tools__spawn`, and use " +
							"`worktree_create`, `worktree_inspect`, `worktree_apply`, and `worktree_discard` for isolated parallel writers.",
					}
				: {}),
			tools: guarded,
			prompt: [promptSection],
			again: againAll(
				againWhen([use.disabled], (off) => FUSION_SWITCHES.filter((s) => off.includes(s)).join(",")),
				againWhen([use.fusionEnabled], (on) => on),
				againWhen([use.strategy], (s) => s),
				againWhen([use.tiers], tierKey),
			),
		};
	});
});
