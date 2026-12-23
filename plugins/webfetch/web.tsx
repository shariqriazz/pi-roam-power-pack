// Page facet for powerpack.webfetch: Settings UI, Override here make form, and transcript tool card.

import { Stack } from "@earendil-works/elanor-react";
import { agentTool, defineFacet, formatBytes, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	PublicIcon,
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
import { LimitRow, ManageRow } from "@earendil-works/pi-roam/v1/web/harness";
import { type CardCall, type ToolCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { readCardArg } from "../../shared/card.ts";
import { toggleDisabled } from "../../shared/switches.ts";
import { FIRST_WEBFETCH, type WebFetchState, WebFetchToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

const TIMEOUT_PRESETS = [10, 20, 30, 60, 120] as const;
const MAX_BYTES_PRESETS = [
	1 * 1024 * 1024,
	2 * 1024 * 1024,
	5 * 1024 * 1024,
	10 * 1024 * 1024,
	25 * 1024 * 1024,
] as const;
const READ = ["disabled", "allowPrivate", "timeoutSeconds", "maxBytes"] as const;

function readUrl(call: CardCall): string | undefined {
	if (call.subject !== undefined && call.subject !== null && typeof call.subject.url === "string") {
		return call.subject.url;
	}
	return readCardArg(call, "url");
}

function readDetails(call: ToolCall): string | undefined {
	if (
		call.details === undefined ||
		call.details === null ||
		typeof call.details !== "object" ||
		Array.isArray(call.details)
	) {
		return undefined;
	}
	const details = call.details as Record<string, unknown>;
	const parts: string[] = [];
	if (typeof details.status === "number") parts.push(`HTTP ${details.status}`);
	if (typeof details.format === "string") parts.push(details.format);
	if (typeof details.bytes === "number") parts.push(formatBytes(details.bytes));
	return parts.length === 0 ? undefined : parts.join(" · ");
}

function WebFetchMake({ overrides, ...props }: MakeProps<WebFetchState>) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_WEBFETCH} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

function FromThing({ thing, ...props }: MakeProps<WebFetchState> & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		WebFetchToolsKind,
		props.workspace,
		thing,
		READ,
		(data): WebFetchState => ({
			disabled: [...data.disabled],
			allowPrivate: data.allowPrivate,
			timeoutSeconds: data.timeoutSeconds,
			maxBytes: data.maxBytes,
		}),
		FIRST_WEBFETCH,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, onState, start }: MakeProps<WebFetchState> & { readonly start: WebFetchState }) {
	const { t } = useMessages(messages);
	const [fields, setFields] = useState<WebFetchState>(start);
	useMakeState(onState, () => ({ kind: "ready", input: fields }), [fields]);

	return (
		<Stack gap="xxSmall">
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				<CheckRow
					checked={!fields.disabled.includes("fetch")}
					description={t("toolFetchLine")}
					label={t("toolFetch")}
					onChange={
						blocked
							? undefined
							: (on) => setFields({ ...fields, disabled: toggleDisabled(fields.disabled, "fetch", on) })
					}
				/>
				<ManageRow
					off={fields.disabled}
					onSwitch={
						blocked
							? undefined
							: (on) => setFields({ ...fields, disabled: toggleDisabled(fields.disabled, MANAGE, on) })
					}
					row={CheckRow}
				/>
			</RowList>
			<RowHeading>{t("networkHeading")}</RowHeading>
			<RowList>
				<CheckRow
					checked={fields.allowPrivate}
					description={t("allowPrivateLine")}
					label={t("allowPrivate")}
					onChange={blocked ? undefined : (allowPrivate) => setFields({ ...fields, allowPrivate })}
				/>
				<LimitRow
					format={(s) => t("seconds", s)}
					label={t("timeoutLabel")}
					onPick={blocked ? undefined : (timeoutSeconds) => setFields({ ...fields, timeoutSeconds })}
					pending={blocked}
					presets={TIMEOUT_PRESETS}
					value={fields.timeoutSeconds}
				/>
				<LimitRow
					format={formatBytes}
					label={t("maxBytesLabel")}
					onPick={blocked ? undefined : (maxBytes) => setFields({ ...fields, maxBytes })}
					pending={blocked}
					presets={MAX_BYTES_PRESETS}
					value={fields.maxBytes}
				/>
			</RowList>
			<RowNote>{t("limitsNote")}</RowNote>
		</Stack>
	);
}

function WebFetchSettings({ held, readOnly }: ThingSettingsProps<typeof WebFetchToolsKind>) {
	const off = useWatch(held.can.read?.disabled);
	const allowPrivate = useWatch(held.can.read?.allowPrivate);
	const timeoutSeconds = useWatch(held.can.read?.timeoutSeconds);
	const maxBytes = useWatch(held.can.read?.maxBytes);
	const edit = readOnly ? undefined : held.can.edit;
	const switchAction = useAction(held);
	const privateAction = useAction(held);
	const timeoutAction = useAction(held);
	const bytesAction = useAction(held);
	const { t } = useMessages(messages);

	if (off === undefined || allowPrivate === undefined || timeoutSeconds === undefined || maxBytes === undefined) {
		return null;
	}
	const switching = edit === undefined || switchAction.pending ? undefined : edit;

	return (
		<Stack
			aria-busy={switchAction.pending || privateAction.pending || timeoutAction.pending || bytesAction.pending}
			data-webfetch-settings
			gap="xxSmall"
		>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={!off.includes("fetch")}
					description={t("toolFetchLine")}
					label={t("toolFetch")}
					onChange={
						switching === undefined
							? undefined
							: (on) => switchAction.run((ctx) => switching.switchTool({ tool: "fetch", on }, ctx))
					}
				/>
				<ManageRow
					off={off}
					onSwitch={
						switching === undefined
							? undefined
							: (on) => switchAction.run((ctx) => switching.switchTool({ tool: MANAGE, on }, ctx))
					}
				/>
			</RowList>
			<ErrorLine text={switchAction.error} />
			<RowHeading>{t("networkHeading")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={allowPrivate}
					description={t("allowPrivateLine")}
					label={t("allowPrivate")}
					onChange={
						edit === undefined || privateAction.pending
							? undefined
							: (next) => privateAction.run((ctx) => edit.configure({ allowPrivate: next }, ctx))
					}
				/>
				<LimitRow
					format={(s) => t("seconds", s)}
					label={t("timeoutLabel")}
					onPick={
						edit === undefined
							? undefined
							: (next) => timeoutAction.run((ctx) => edit.configure({ timeoutSeconds: next }, ctx))
					}
					pending={timeoutAction.pending}
					presets={TIMEOUT_PRESETS}
					value={timeoutSeconds}
				/>
				<LimitRow
					format={formatBytes}
					label={t("maxBytesLabel")}
					onPick={
						edit === undefined
							? undefined
							: (next) => bytesAction.run((ctx) => edit.configure({ maxBytes: next }, ctx))
					}
					pending={bytesAction.pending}
					presets={MAX_BYTES_PRESETS}
					value={maxBytes}
				/>
			</RowList>
			<ErrorLine text={privateAction.error} />
			<ErrorLine text={timeoutAction.error} />
			<ErrorLine text={bytesAction.error} />
			<RowNote>{t("limitsNote")}</RowNote>
		</Stack>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, WebFetchToolsKind, {
		title: messages.message("kindTitle"),
		icon: PublicIcon,
		views: [],
		configuration: true,
		hiddenLine: messages.message("toolsHidden"),
		settings: { component: WebFetchSettings },
		make: { component: WebFetchMake },
	});

	toolCard(self, agentTool(WebFetchToolsKind.name, "fetch"), {
		describe: (call) => {
			const url = readUrl(call);
			return url === undefined
				? { kind: "read", verb: messages.message("cardFetchFallback") }
				: { kind: "read", verb: messages.message("cardFetched", url), object: url };
		},
		running: (call) => {
			const url = readUrl(call);
			return url === undefined
				? { kind: "read", verb: messages.message("cardFetchingFallback") }
				: { kind: "read", verb: messages.message("cardFetching", url), object: url };
		},
		description: (call) => readDetails(call),
		summary: (count, place) => ({ message: messages.message("cardSummary", count, place), count }),
	});

	self.contribute(Translations, messages.translations);
});
