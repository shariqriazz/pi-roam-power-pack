// Page facet for powerpack.compaction: workspace Settings form and Override here make form.

import { Stack } from "@earendil-works/elanor-react";
import { defineFacet, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	CompressIcon,
	ErrorLine,
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow } from "@earendil-works/pi-roam/v1/web/harness";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import {
	type CompactionConfig,
	CompactionSettingsKind,
	DEFAULT_USER_MESSAGE_TOKENS,
	FIRST_COMPACTION,
} from "./contract.ts";
import { messages } from "./messages.ts";

const RESERVE_PRESETS = [4_096, 8_192, 16_384, 32_768, 65_536] as const;
const KEEP_RECENT_PRESETS = [8_000, 16_000, 20_000, 40_000, 60_000] as const;
const BACKGROUND_PRESETS = [0, 16_384, 32_768, 65_536] as const;
const USER_MESSAGES_PRESETS = [0, 3_000, 6_000, 12_000] as const;
const READ = ["config"] as const;

function CompactionMake({ overrides, ...props }: MakeProps<Partial<CompactionConfig>>) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_COMPACTION} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

function FromThing({ thing, ...props }: MakeProps<Partial<CompactionConfig>> & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		CompactionSettingsKind,
		props.workspace,
		thing,
		READ,
		(data): CompactionConfig => data.config,
		FIRST_COMPACTION,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({
	workspace,
	blocked,
	onState,
	start,
}: MakeProps<Partial<CompactionConfig>> & { readonly start: CompactionConfig }) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const [fields, setFields] = useState<CompactionConfig>(start);
	useMakeState(onState, () => ({ kind: "ready", input: fields }), [fields]);

	return (
		<Stack gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				<CheckRow
					checked={fields.enabled}
					description={t("structuredLine")}
					label={t("structuredLabel")}
					onChange={blocked ? undefined : (enabled) => setFields({ ...fields, enabled })}
				/>
				<CheckRow
					checked={fields.autoEnabled}
					description={t("autoLine")}
					label={t("autoLabel")}
					onChange={blocked ? undefined : (autoEnabled) => setFields({ ...fields, autoEnabled })}
				/>
			</RowList>
			<RowHeading>{t("thresholdsHeading")}</RowHeading>
			<RowList>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("reserveLabel")}
					onPick={blocked ? undefined : (reserveTokens) => setFields({ ...fields, reserveTokens })}
					pending={blocked}
					presets={RESERVE_PRESETS}
					value={fields.reserveTokens}
				/>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("keepRecentLabel")}
					onPick={blocked ? undefined : (keepRecentTokens) => setFields({ ...fields, keepRecentTokens })}
					pending={blocked}
					presets={KEEP_RECENT_PRESETS}
					value={fields.keepRecentTokens}
				/>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("backgroundLabel")}
					onPick={blocked ? undefined : (backgroundTokens) => setFields({ ...fields, backgroundTokens })}
					pending={blocked}
					presets={BACKGROUND_PRESETS}
					value={fields.backgroundTokens}
				/>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("userMessagesLabel")}
					onPick={blocked ? undefined : (maxUserMessageTokens) => setFields({ ...fields, maxUserMessageTokens })}
					pending={blocked}
					presets={USER_MESSAGES_PRESETS}
					value={fields.maxUserMessageTokens ?? DEFAULT_USER_MESSAGE_TOKENS}
				/>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={blocked ? undefined : (customModel) => setFields({ ...fields, customModel })}
					onNone={blocked ? undefined : () => setFields({ ...fields, customModel: null })}
					value={fields.customModel}
					variant="rows"
				/>
			</RowList>
			<RowNote>{t("customModelNote")}</RowNote>
		</Stack>
	);
}

function CompactionSettings({ workspace, held, readOnly }: ThingSettingsProps<typeof CompactionSettingsKind>) {
	const config = useWatch(held.can.read?.config);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const edit = readOnly ? undefined : held.can.edit;
	const toggleAction = useAction(held);
	const limitAction = useAction(held);
	const modelAction = useAction(held);
	const { t } = useMessages(messages);

	if (config === undefined) return null;

	return (
		<Stack
			aria-busy={toggleAction.pending || limitAction.pending || modelAction.pending}
			data-compaction-settings
			gap="xxSmall"
		>
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={config.enabled}
					description={t("structuredLine")}
					label={t("structuredLabel")}
					onChange={
						edit === undefined || toggleAction.pending
							? undefined
							: (enabled) => toggleAction.run((ctx) => edit.configure({ enabled }, ctx))
					}
				/>
				<SwitchRow
					checked={config.autoEnabled}
					description={t("autoLine")}
					label={t("autoLabel")}
					onChange={
						edit === undefined || toggleAction.pending
							? undefined
							: (autoEnabled) => toggleAction.run((ctx) => edit.configure({ autoEnabled }, ctx))
					}
				/>
			</RowList>
			<ErrorLine text={toggleAction.error} />

			<RowHeading>{t("thresholdsHeading")}</RowHeading>
			<RowList>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("reserveLabel")}
					onPick={
						edit === undefined
							? undefined
							: (reserveTokens) => limitAction.run((ctx) => edit.configure({ reserveTokens }, ctx))
					}
					pending={limitAction.pending}
					presets={RESERVE_PRESETS}
					value={config.reserveTokens}
				/>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("keepRecentLabel")}
					onPick={
						edit === undefined
							? undefined
							: (keepRecentTokens) => limitAction.run((ctx) => edit.configure({ keepRecentTokens }, ctx))
					}
					pending={limitAction.pending}
					presets={KEEP_RECENT_PRESETS}
					value={config.keepRecentTokens}
				/>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("backgroundLabel")}
					onPick={
						edit === undefined
							? undefined
							: (backgroundTokens) => limitAction.run((ctx) => edit.configure({ backgroundTokens }, ctx))
					}
					pending={limitAction.pending}
					presets={BACKGROUND_PRESETS}
					value={config.backgroundTokens}
				/>
				<LimitRow
					format={(n) => t("tokens", n)}
					label={t("userMessagesLabel")}
					onPick={
						edit === undefined
							? undefined
							: (maxUserMessageTokens) => limitAction.run((ctx) => edit.configure({ maxUserMessageTokens }, ctx))
					}
					pending={limitAction.pending}
					presets={USER_MESSAGES_PRESETS}
					value={config.maxUserMessageTokens ?? DEFAULT_USER_MESSAGE_TOKENS}
				/>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={
						edit === undefined || modelAction.pending
							? undefined
							: (customModel) => modelAction.run((ctx) => edit.configure({ customModel }, ctx))
					}
					onNone={
						edit === undefined || modelAction.pending
							? undefined
							: () => modelAction.run((ctx) => edit.configure({ customModel: null }, ctx))
					}
					value={config.customModel}
					variant="rows"
				/>
			</RowList>
			<RowNote>{t("customModelNote")}</RowNote>
			<ErrorLine text={limitAction.error} />
			<ErrorLine text={modelAction.error} />
		</Stack>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, CompactionSettingsKind, {
		title: messages.message("kindTitle"),
		icon: CompressIcon,
		views: [],
		configuration: true,
		hiddenLine: messages.message("hiddenLine"),
		settings: { component: CompactionSettings },
		make: { component: CompactionMake },
	});
	self.contribute(Translations, messages.translations);
});
