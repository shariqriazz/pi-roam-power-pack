// Page facet for powerpack.media: Settings UI, Override here make form, and transcript tool cards.

import { Stack } from "@earendil-works/elanor-react";
import { agentTool, defineFacet, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	ImageIcon,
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
import { type CardCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { readCardArg } from "../../shared/card.ts";
import { toggleDisabled } from "../../shared/switches.ts";
import { FIRST_MEDIA, MEDIA_TOOLS, type MediaState, type MediaTool, MediaToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

const FILE_MB_PRESETS = [5, 10, 20, 50, 100] as const;
const MAX_VIEWS_PRESETS = [0, 1, 3, 5, 10] as const;
const READ = ["disabled", "imageModel", "videoModel", "audioModel", "maxFileMB", "maxViewsPerImage"] as const;

const LABELS: Readonly<
	Record<
		MediaTool,
		{
			readonly label: "toolViewImage" | "toolAskImage" | "toolAskVideo" | "toolAskAudio";
			readonly line: "toolViewImageLine" | "toolAskImageLine" | "toolAskVideoLine" | "toolAskAudioLine";
		}
	>
> = {
	"view-image": { label: "toolViewImage", line: "toolViewImageLine" },
	"ask-image": { label: "toolAskImage", line: "toolAskImageLine" },
	"ask-video": { label: "toolAskVideo", line: "toolAskVideoLine" },
	"ask-audio": { label: "toolAskAudio", line: "toolAskAudioLine" },
};

function MediaMake({ overrides, ...props }: MakeProps<MediaState>) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_MEDIA} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

function FromThing({ thing, ...props }: MakeProps<MediaState> & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		MediaToolsKind,
		props.workspace,
		thing,
		READ,
		(data): MediaState => ({
			disabled: [...data.disabled],
			imageModel: data.imageModel,
			videoModel: data.videoModel,
			audioModel: data.audioModel,
			maxFileMB: data.maxFileMB,
			maxViewsPerImage: data.maxViewsPerImage,
		}),
		FIRST_MEDIA,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ workspace, blocked, onState, start }: MakeProps<MediaState> & { readonly start: MediaState }) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const [fields, setFields] = useState<MediaState>(start);
	useMakeState(onState, () => ({ kind: "ready", input: fields }), [fields]);

	return (
		<Stack gap="xxSmall">
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				{MEDIA_TOOLS.map((tool) => (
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
			<RowHeading>{t("imageModelHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={blocked ? undefined : (imageModel) => setFields({ ...fields, imageModel })}
					onNone={blocked ? undefined : () => setFields({ ...fields, imageModel: null })}
					value={fields.imageModel}
					variant="rows"
				/>
			</RowList>
			<RowHeading>{t("videoModelHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={blocked ? undefined : (videoModel) => setFields({ ...fields, videoModel })}
					onNone={blocked ? undefined : () => setFields({ ...fields, videoModel: null })}
					value={fields.videoModel}
					variant="rows"
				/>
			</RowList>
			<RowHeading>{t("audioModelHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={blocked ? undefined : (audioModel) => setFields({ ...fields, audioModel })}
					onNone={blocked ? undefined : () => setFields({ ...fields, audioModel: null })}
					value={fields.audioModel}
					variant="rows"
				/>
			</RowList>
			<RowHeading>{t("modelsHeading")}</RowHeading>
			<RowList>
				<LimitRow
					format={(n) => t("megabytes", n)}
					label={t("maxFileLabel")}
					onPick={blocked ? undefined : (maxFileMB) => setFields({ ...fields, maxFileMB })}
					pending={blocked}
					presets={FILE_MB_PRESETS}
					value={fields.maxFileMB}
				/>
				<LimitRow
					format={(n) => t("viewsCount", n)}
					label={t("maxViewsLabel")}
					onPick={blocked ? undefined : (maxViewsPerImage) => setFields({ ...fields, maxViewsPerImage })}
					pending={blocked}
					presets={MAX_VIEWS_PRESETS}
					value={fields.maxViewsPerImage}
				/>
			</RowList>
			<RowNote>{t("modelsNote")}</RowNote>
		</Stack>
	);
}

function MediaSettings({ workspace, held, readOnly }: ThingSettingsProps<typeof MediaToolsKind>) {
	const off = useWatch(held.can.read?.disabled);
	const imageModel = useWatch(held.can.read?.imageModel);
	const videoModel = useWatch(held.can.read?.videoModel);
	const audioModel = useWatch(held.can.read?.audioModel);
	const maxFileMB = useWatch(held.can.read?.maxFileMB);
	const maxViewsPerImage = useWatch(held.can.read?.maxViewsPerImage);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const edit = readOnly ? undefined : held.can.edit;
	const switchAction = useAction(held);
	const modelAction = useAction(held);
	const limitAction = useAction(held);
	const { t } = useMessages(messages);

	if (
		off === undefined ||
		imageModel === undefined ||
		videoModel === undefined ||
		audioModel === undefined ||
		maxFileMB === undefined ||
		maxViewsPerImage === undefined
	) {
		return null;
	}
	const switching = edit === undefined || switchAction.pending ? undefined : edit;
	const pickingModel = edit === undefined || modelAction.pending ? undefined : edit;

	return (
		<Stack
			aria-busy={switchAction.pending || modelAction.pending || limitAction.pending}
			data-media-settings
			gap="xxSmall"
		>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				{MEDIA_TOOLS.map((tool) => (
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

			<RowHeading>{t("imageModelHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={
						pickingModel === undefined
							? undefined
							: (next) => modelAction.run((ctx) => pickingModel.configure({ imageModel: next }, ctx))
					}
					onNone={
						pickingModel === undefined
							? undefined
							: () => modelAction.run((ctx) => pickingModel.configure({ imageModel: null }, ctx))
					}
					value={imageModel}
					variant="rows"
				/>
			</RowList>

			<RowHeading>{t("videoModelHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={
						pickingModel === undefined
							? undefined
							: (next) => modelAction.run((ctx) => pickingModel.configure({ videoModel: next }, ctx))
					}
					onNone={
						pickingModel === undefined
							? undefined
							: () => modelAction.run((ctx) => pickingModel.configure({ videoModel: null }, ctx))
					}
					value={videoModel}
					variant="rows"
				/>
			</RowList>

			<RowHeading>{t("audioModelHeading")}</RowHeading>
			<RowList>
				<ModelPicker
					addProvidersAt={workspace}
					models={models}
					onChange={
						pickingModel === undefined
							? undefined
							: (next) => modelAction.run((ctx) => pickingModel.configure({ audioModel: next }, ctx))
					}
					onNone={
						pickingModel === undefined
							? undefined
							: () => modelAction.run((ctx) => pickingModel.configure({ audioModel: null }, ctx))
					}
					value={audioModel}
					variant="rows"
				/>
			</RowList>

			<RowHeading>{t("modelsHeading")}</RowHeading>
			<RowList>
				<LimitRow
					format={(n) => t("megabytes", n)}
					label={t("maxFileLabel")}
					onPick={
						edit === undefined
							? undefined
							: (next) => limitAction.run((ctx) => edit.configure({ maxFileMB: next }, ctx))
					}
					pending={limitAction.pending}
					presets={FILE_MB_PRESETS}
					value={maxFileMB}
				/>
				<LimitRow
					format={(n) => t("viewsCount", n)}
					label={t("maxViewsLabel")}
					onPick={
						edit === undefined
							? undefined
							: (next) => limitAction.run((ctx) => edit.configure({ maxViewsPerImage: next }, ctx))
					}
					pending={limitAction.pending}
					presets={MAX_VIEWS_PRESETS}
					value={maxViewsPerImage}
				/>
			</RowList>
			<RowNote>{t("modelsNote")}</RowNote>
			<ErrorLine text={modelAction.error} />
			<ErrorLine text={limitAction.error} />
		</Stack>
	);
}

function readPath(call: CardCall): string | undefined {
	if (call.subject !== undefined && call.subject !== null && typeof call.subject.path === "string") {
		return call.subject.path;
	}
	return readCardArg(call, "path");
}

export default defineFacet((_host, self) => {
	thingPage(self, MediaToolsKind, {
		title: messages.message("kindTitle"),
		icon: ImageIcon,
		views: [],
		configuration: true,
		hiddenLine: messages.message("toolsHidden"),
		settings: { component: MediaSettings },
		make: { component: MediaMake },
	});

	for (const [verb, key] of [
		["view-image", "cardViewImage"],
		["ask-image", "cardAskImage"],
		["ask-video", "cardAskVideo"],
		["ask-audio", "cardAskAudio"],
	] as const) {
		toolCard(self, agentTool(MediaToolsKind.name, verb), {
			describe: (call) => {
				const path = readPath(call);
				return path === undefined
					? { kind: "read", verb: messages.message("cardFallback") }
					: { kind: "read", verb: messages.message(key, path), object: path };
			},
		});
	}

	self.contribute(Translations, messages.translations);
});
