// Page facet for powerpack.fusion: Settings UI for Fusion mode, tier models, switches, and tool cards.

import { Stack } from "@earendil-works/elanor-react";
import { agentTool, defineFacet, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ChoiceRow,
	ErrorLine,
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	SmartToyIcon,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { readCardSubjectOrArg } from "../../shared/card.ts";
import { toggleDisabled } from "../../shared/switches.ts";
import {
	DEFAULT_FUSION_STRATEGY,
	FIRST_FUSION,
	FUSION_TOOLS,
	FusionConfigKind,
	type FusionState,
	type FusionTool,
} from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["disabled", "fusionEnabled", "strategy", "tiers"] as const;

const LABELS: Readonly<
	Record<
		FusionTool,
		{ readonly label: "toolProfiles" | "toolWorktrees"; readonly line: "toolProfilesLine" | "toolWorktreesLine" }
	>
> = {
	profiles: { label: "toolProfiles", line: "toolProfilesLine" },
	worktrees: { label: "toolWorktrees", line: "toolWorktreesLine" },
};

function FusionMake({ overrides, ...props }: MakeProps<FusionState>) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_FUSION} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

function FromThing({ thing, ...props }: MakeProps<FusionState> & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		FusionConfigKind,
		props.workspace,
		thing,
		READ,
		(data): FusionState => ({
			disabled: [...data.disabled],
			fusionEnabled: data.fusionEnabled,
			strategy: data.strategy,
			tiers: data.tiers,
		}),
		FIRST_FUSION,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ workspace, blocked, onState, start }: MakeProps<FusionState> & { readonly start: FusionState }) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const [fields, setFields] = useState<FusionState>(start);
	useMakeState(onState, () => ({ kind: "ready", input: fields }), [fields]);

	return (
		<Stack gap="xxSmall">
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				<CheckRow
					checked={fields.fusionEnabled}
					description={t("fusionModeLine")}
					label={t("fusionModeLabel")}
					onChange={blocked ? undefined : (fusionEnabled) => setFields({ ...fields, fusionEnabled })}
				/>
				{FUSION_TOOLS.map((tool) => (
					<CheckRow
						checked={!fields.disabled.includes(tool)}
						description={t(LABELS[tool].line)}
						key={tool}
						label={t(LABELS[tool].label)}
						onChange={
							blocked
								? undefined
								: (on) => setFields({ ...fields, disabled: toggleDisabled(fields.disabled, tool, on) })
						}
					/>
				))}
			</RowList>

			<RowHeading>{t("strategyHeading")}</RowHeading>
			<RowList>
				<ChoiceRow
					Icon={undefined}
					current={(fields.strategy ?? DEFAULT_FUSION_STRATEGY) === "cascade"}
					description={t("strategyCascadeLine")}
					disabled={blocked}
					name={t("strategyCascade")}
					onChoose={blocked ? undefined : () => setFields({ ...fields, strategy: "cascade" })}
				/>
				<ChoiceRow
					Icon={undefined}
					current={(fields.strategy ?? DEFAULT_FUSION_STRATEGY) === "delegate"}
					description={t("strategyDelegateLine")}
					disabled={blocked}
					name={t("strategyDelegate")}
					onChoose={blocked ? undefined : () => setFields({ ...fields, strategy: "delegate" })}
				/>
			</RowList>

			<RowHeading>{t("lightTierHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={blocked ? undefined : (light) => setFields({ ...fields, tiers: { ...fields.tiers, light } })}
					onNone={blocked ? undefined : () => setFields({ ...fields, tiers: { ...fields.tiers, light: null } })}
					value={fields.tiers.light}
					variant="rows"
				/>
			</RowList>

			<RowHeading>{t("mediumTierHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={blocked ? undefined : (medium) => setFields({ ...fields, tiers: { ...fields.tiers, medium } })}
					onNone={blocked ? undefined : () => setFields({ ...fields, tiers: { ...fields.tiers, medium: null } })}
					value={fields.tiers.medium}
					variant="rows"
				/>
			</RowList>

			<RowHeading>{t("heavyTierHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={blocked ? undefined : (heavy) => setFields({ ...fields, tiers: { ...fields.tiers, heavy } })}
					onNone={blocked ? undefined : () => setFields({ ...fields, tiers: { ...fields.tiers, heavy: null } })}
					value={fields.tiers.heavy}
					variant="rows"
				/>
			</RowList>
			<RowNote>{t("tiersNote")}</RowNote>
		</Stack>
	);
}

function FusionSettings({ workspace, held, readOnly }: ThingSettingsProps<typeof FusionConfigKind>) {
	const off = useWatch(held.can.read?.disabled);
	const fusionEnabled = useWatch(held.can.read?.fusionEnabled);
	const strategy = useWatch(held.can.read?.strategy);
	const tiers = useWatch(held.can.read?.tiers);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const edit = readOnly ? undefined : held.can.edit;
	const switchAction = useAction(held);
	const modeAction = useAction(held);
	const tierAction = useAction(held);
	const { t } = useMessages(messages);

	if (off === undefined || fusionEnabled === undefined || strategy === undefined || tiers === undefined) return null;
	const switching = edit === undefined || switchAction.pending ? undefined : edit;
	const pickingTier = edit === undefined || tierAction.pending ? undefined : edit;

	return (
		<Stack
			aria-busy={switchAction.pending || modeAction.pending || tierAction.pending}
			data-fusion-settings
			gap="xxSmall"
		>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={fusionEnabled}
					description={t("fusionModeLine")}
					label={t("fusionModeLabel")}
					onChange={
						edit === undefined || modeAction.pending
							? undefined
							: (next) => modeAction.run((ctx) => edit.configure({ fusionEnabled: next }, ctx))
					}
				/>
				{FUSION_TOOLS.map((tool) => (
					<SwitchRow
						checked={!off.includes(tool)}
						description={t(LABELS[tool].line)}
						key={tool}
						label={t(LABELS[tool].label)}
						onChange={
							switching === undefined
								? undefined
								: (on) => switchAction.run((ctx) => switching.switchTool({ tool, on }, ctx))
						}
					/>
				))}
			</RowList>
			<ErrorLine text={switchAction.error} />
			<ErrorLine text={modeAction.error} />

			<RowHeading>{t("strategyHeading")}</RowHeading>
			<RowList>
				<ChoiceRow
					Icon={undefined}
					current={strategy === "cascade"}
					description={t("strategyCascadeLine")}
					disabled={edit === undefined || modeAction.pending}
					name={t("strategyCascade")}
					onChoose={
						edit === undefined || modeAction.pending
							? undefined
							: () => modeAction.run((ctx) => edit.configure({ strategy: "cascade" }, ctx))
					}
				/>
				<ChoiceRow
					Icon={undefined}
					current={strategy === "delegate"}
					description={t("strategyDelegateLine")}
					disabled={edit === undefined || modeAction.pending}
					name={t("strategyDelegate")}
					onChoose={
						edit === undefined || modeAction.pending
							? undefined
							: () => modeAction.run((ctx) => edit.configure({ strategy: "delegate" }, ctx))
					}
				/>
			</RowList>

			<RowHeading>{t("lightTierHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={
						pickingTier === undefined
							? undefined
							: (light) => tierAction.run((ctx) => pickingTier.configure({ light }, ctx))
					}
					onNone={
						pickingTier === undefined
							? undefined
							: () => tierAction.run((ctx) => pickingTier.configure({ light: null }, ctx))
					}
					value={tiers.light}
					variant="rows"
				/>
			</RowList>

			<RowHeading>{t("mediumTierHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={
						pickingTier === undefined
							? undefined
							: (medium) => tierAction.run((ctx) => pickingTier.configure({ medium }, ctx))
					}
					onNone={
						pickingTier === undefined
							? undefined
							: () => tierAction.run((ctx) => pickingTier.configure({ medium: null }, ctx))
					}
					value={tiers.medium}
					variant="rows"
				/>
			</RowList>

			<RowHeading>{t("heavyTierHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={
						pickingTier === undefined
							? undefined
							: (heavy) => tierAction.run((ctx) => pickingTier.configure({ heavy }, ctx))
					}
					onNone={
						pickingTier === undefined
							? undefined
							: () => tierAction.run((ctx) => pickingTier.configure({ heavy: null }, ctx))
					}
					value={tiers.heavy}
					variant="rows"
				/>
			</RowList>
			<RowNote>{t("tiersNote")}</RowNote>
			<ErrorLine text={tierAction.error} />
		</Stack>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, FusionConfigKind, {
		title: messages.message("kindTitle"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
		hiddenLine: messages.message("toolsHidden"),
		settings: { component: FusionSettings },
		make: { component: FusionMake },
	});

	toolCard(self, agentTool(FusionConfigKind.name, "profiles"), {
		describe: () => ({ kind: "read", verb: messages.message("cardProfiles") }),
	});
	toolCard(self, agentTool(FusionConfigKind.name, "resolve-profile"), {
		describe: (call) => {
			const profile = readCardSubjectOrArg(call, "profile");
			return profile === undefined
				? { kind: "read", verb: messages.message("cardResolveProfileFallback") }
				: { kind: "read", verb: messages.message("cardResolveProfile", profile), object: profile };
		},
	});
	toolCard(self, agentTool(FusionConfigKind.name, "worktree-create"), {
		describe: (call) => {
			const name = readCardSubjectOrArg(call, "name") ?? "worktree";
			return { kind: "command", verb: messages.message("cardWorktreeCreate", name), object: name };
		},
	});
	toolCard(self, agentTool(FusionConfigKind.name, "worktree-inspect"), {
		describe: () => ({ kind: "read", verb: messages.message("cardWorktreeInspect") }),
	});
	toolCard(self, agentTool(FusionConfigKind.name, "worktree-apply"), {
		describe: () => ({ kind: "edit", verb: messages.message("cardWorktreeApply") }),
	});
	toolCard(self, agentTool(FusionConfigKind.name, "worktree-discard"), {
		describe: () => ({ kind: "command", verb: messages.message("cardWorktreeDiscard") }),
	});

	self.contribute(Translations, messages.translations);
});
