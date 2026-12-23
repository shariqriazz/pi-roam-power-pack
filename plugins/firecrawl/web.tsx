// Page facet for powerpack.firecrawl: Settings UI with encrypted API key custody, connection test, and tool cards.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { agentTool, defineFacet, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	InputRow,
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	SearchIcon,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow, ManageRow } from "@earendil-works/pi-roam/v1/web/harness";
import { type CardCall, type ToolCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { readCardArg } from "../../shared/card.ts";
import { toggleDisabled } from "../../shared/switches.ts";
import {
	DEFAULT_SEARCH_LIMIT,
	FIRECRAWL_TOOLS,
	type FirecrawlSwitch,
	type FirecrawlTool,
	FirecrawlToolsKind,
	type KeySource,
} from "./contract.ts";
import { messages } from "./messages.ts";

const LIMIT_PRESETS = [3, 5, 10, 15, 20] as const;
const READ = ["disabled", "defaultLimit"] as const;

type MakeFields = {
	readonly disabled: FirecrawlSwitch[];
	readonly defaultLimit: number;
};

const FIRST: MakeFields = {
	disabled: [],
	defaultLimit: DEFAULT_SEARCH_LIMIT,
};

const LABELS: Readonly<
	Record<
		FirecrawlTool,
		{
			readonly label: "toolSearch" | "toolScrape" | "toolDevSearch";
			readonly line: "toolSearchLine" | "toolScrapeLine" | "toolDevSearchLine";
		}
	>
> = {
	search: { label: "toolSearch", line: "toolSearchLine" },
	scrape: { label: "toolScrape", line: "toolScrapeLine" },
	"dev-search": { label: "toolDevSearch", line: "toolDevSearchLine" },
};

function FirecrawlMake({ overrides, ...props }: MakeProps<MakeFields>) {
	return overrides === undefined ? <MakeForm {...props} start={FIRST} /> : <FromThing {...props} thing={overrides} />;
}

function FromThing({ thing, ...props }: MakeProps<MakeFields> & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		FirecrawlToolsKind,
		props.workspace,
		thing,
		READ,
		(data): MakeFields => ({
			disabled: [...data.disabled],
			defaultLimit: data.defaultLimit,
		}),
		FIRST,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, onState, start }: MakeProps<MakeFields> & { readonly start: MakeFields }) {
	const { t } = useMessages(messages);
	const [fields, setFields] = useState<MakeFields>(start);
	useMakeState(onState, () => ({ kind: "ready", input: fields }), [fields]);

	return (
		<Stack gap="xxSmall">
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				{FIRECRAWL_TOOLS.map((tool) => (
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
			<RowHeading>{t("apiHeading")}</RowHeading>
			<RowList>
				<LimitRow
					format={(n) => t("resultsCount", n)}
					label={t("defaultLimitLabel")}
					onPick={blocked ? undefined : (defaultLimit) => setFields({ ...fields, defaultLimit })}
					pending={blocked}
					presets={LIMIT_PRESETS}
					value={fields.defaultLimit}
				/>
			</RowList>
		</Stack>
	);
}

function keySourceLabel(source: KeySource) {
	switch (source) {
		case "vault":
			return "keySavedVault" as const;
		case "env":
			return "keySavedEnv" as const;
		case "none":
			return "keyNotSaved" as const;
	}
}

function FirecrawlSettings(props: ThingSettingsProps<typeof FirecrawlToolsKind>) {
	// Keying the inner form by `thing` ensures plaintext key drafts and test status never leak across workspaces.
	return <FirecrawlSettingsBody {...props} key={props.thing} />;
}

function FirecrawlSettingsBody({ held, readOnly }: ThingSettingsProps<typeof FirecrawlToolsKind>) {
	const off = useWatch(held.can.read?.disabled);
	const apiUrl = useWatch(held.can.read?.apiUrl);
	const defaultLimit = useWatch(held.can.read?.defaultLimit);
	const keySource = useWatch(held.can.read?.keySource);
	const edit = readOnly ? undefined : held.can.edit;
	const creds = readOnly ? undefined : held.can.credentials;

	const switchAction = useAction(held);
	const urlAction = useAction(held);
	const limitAction = useAction(held);
	const keyAction = useAction(held);
	const testAction = useAction(held);

	const [urlDraft, setUrlDraft] = useState<string | undefined>(undefined);
	const [keyDraft, setKeyDraft] = useState("");
	const [testStatus, setTestStatus] = useState<{ readonly ok: boolean; readonly text: string } | undefined>(undefined);
	const { t } = useMessages(messages);

	if (off === undefined || apiUrl === undefined || defaultLimit === undefined || keySource === undefined) return null;

	const switching = edit === undefined || switchAction.pending ? undefined : edit;
	const shownUrl = urlDraft ?? apiUrl;
	const hasAnyKey = keySource !== "none";
	const busy =
		switchAction.pending || urlAction.pending || limitAction.pending || keyAction.pending || testAction.pending;

	const saveKey = async () => {
		if (creds === undefined || keyDraft.trim() === "") return;
		const res = await keyAction.run((ctx) => creds.setApiKey({ apiKey: keyDraft }, ctx));
		if (res.kind === "done") {
			setKeyDraft("");
			setTestStatus(undefined);
		}
	};

	const saveUrl = async () => {
		if (creds === undefined || urlDraft === undefined || urlDraft === apiUrl) return;
		const res = await urlAction.run((ctx) => creds.setApiUrl({ apiUrl: urlDraft }, ctx));
		if (res.kind === "done") {
			setUrlDraft(undefined);
			setTestStatus(undefined);
		}
	};

	return (
		<Stack aria-busy={busy} data-firecrawl-settings gap="xxSmall">
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				{FIRECRAWL_TOOLS.map((tool) => (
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

			<RowHeading>{t("apiHeading")}</RowHeading>
			<RowList>
				<ValueRow label={t("apiKeyLabel")} value={t(keySourceLabel(keySource))} />
				{creds !== undefined && (
					<InputRow
						label={t("apiKeyLabel")}
						onChange={setKeyDraft}
						onSubmit={() => void saveKey()}
						placeholder={t("apiKeyPlaceholder")}
						secret
						value={keyDraft}
					/>
				)}
				{creds !== undefined ? (
					<InputRow
						label={t("apiUrlLabel")}
						onChange={setUrlDraft}
						onSubmit={() => void saveUrl()}
						value={shownUrl}
					/>
				) : (
					<ValueRow label={t("apiUrlLabel")} value={apiUrl} />
				)}
				<LimitRow
					format={(n) => t("resultsCount", n)}
					label={t("defaultLimitLabel")}
					onPick={
						edit === undefined
							? undefined
							: (next) => limitAction.run((ctx) => edit.configure({ defaultLimit: next }, ctx))
					}
					pending={limitAction.pending}
					presets={LIMIT_PRESETS}
					value={defaultLimit}
				/>
			</RowList>

			<Stack direction="row" gap="xSmall">
				{creds !== undefined && (
					<Button disabled={keyDraft.trim() === ""} onClick={() => void saveKey()} pending={keyAction.pending}>
						{t("saveKey")}
					</Button>
				)}
				{creds !== undefined && keySource === "vault" && (
					<Button
						hierarchy="secondary"
						onClick={async () => {
							const res = await keyAction.run((ctx) => creds.clearApiKey({}, ctx));
							if (res.kind === "done") setTestStatus(undefined);
						}}
						pending={keyAction.pending}
					>
						{t("clearKey")}
					</Button>
				)}
				{creds !== undefined && urlDraft !== undefined && urlDraft !== apiUrl && (
					<Button hierarchy="secondary" onClick={() => void saveUrl()} pending={urlAction.pending}>
						{t("saveUrl")}
					</Button>
				)}
				{creds !== undefined && hasAnyKey && (
					<Button
						hierarchy="secondary"
						onClick={async () => {
							const res = await testAction.run((ctx) => creds.testConnection({}, ctx));
							if (res.kind === "done") {
								setTestStatus({ ok: res.value.ok, text: res.value.message });
							}
						}}
						pending={testAction.pending}
					>
						{t("testConnection")}
					</Button>
				)}
			</Stack>

			{testStatus !== undefined &&
				(testStatus.ok ? (
					<Text data-firecrawl-test-status="ok">{testStatus.text}</Text>
				) : (
					<ErrorLine text={testStatus.text} />
				))}
			<ErrorLine text={keyAction.error} />
			<ErrorLine text={urlAction.error} />
			<ErrorLine text={limitAction.error} />
			<ErrorLine text={testAction.error} />
			<RowNote>{t("apiNote")}</RowNote>
		</Stack>
	);
}

function readSubjectOrArg(call: CardCall, key: string): string | undefined {
	if (call.subject !== undefined && call.subject !== null && typeof call.subject[key] === "string") {
		return call.subject[key];
	}
	return readCardArg(call, key);
}

function readSearchDetails(call: ToolCall): string | undefined {
	if (
		call.details === undefined ||
		call.details === null ||
		typeof call.details !== "object" ||
		Array.isArray(call.details)
	) {
		return undefined;
	}
	const details = call.details as Record<string, unknown>;
	return typeof details.total === "number" ? `${details.total} hits` : undefined;
}

function readScrapeDetails(call: ToolCall): string | undefined {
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
	if (typeof details.statusCode === "number") parts.push(`HTTP ${details.statusCode}`);
	if (typeof details.title === "string" && details.title !== "") parts.push(details.title);
	return parts.length === 0 ? undefined : parts.join(" · ");
}

export default defineFacet((_host, self) => {
	thingPage(self, FirecrawlToolsKind, {
		title: messages.message("kindTitle"),
		icon: SearchIcon,
		views: [],
		configuration: true,
		hiddenLine: messages.message("toolsHidden"),
		settings: { component: FirecrawlSettings },
		make: { component: FirecrawlMake },
	});

	toolCard(self, agentTool(FirecrawlToolsKind.name, "search"), {
		describe: (call) => {
			const query = readSubjectOrArg(call, "query");
			return query === undefined
				? { kind: "search", verb: messages.message("cardSearchFallback") }
				: { kind: "search", verb: messages.message("cardSearched", query), object: query };
		},
		running: (call) => {
			const query = readSubjectOrArg(call, "query");
			return query === undefined
				? { kind: "search", verb: messages.message("cardSearchingFallback") }
				: { kind: "search", verb: messages.message("cardSearching", query), object: query };
		},
		description: readSearchDetails,
		summary: (count, place) => ({ message: messages.message("cardSummarySearch", count, place), count }),
	});

	toolCard(self, agentTool(FirecrawlToolsKind.name, "scrape"), {
		describe: (call) => {
			const url = readSubjectOrArg(call, "url");
			return url === undefined
				? { kind: "read", verb: messages.message("cardScrapeFallback") }
				: { kind: "read", verb: messages.message("cardScraped", url), object: url };
		},
		running: (call) => {
			const url = readSubjectOrArg(call, "url");
			return url === undefined
				? { kind: "read", verb: messages.message("cardScrapingFallback") }
				: { kind: "read", verb: messages.message("cardScraping", url), object: url };
		},
		description: readScrapeDetails,
		summary: (count, place) => ({ message: messages.message("cardSummaryScrape", count, place), count }),
	});

	toolCard(self, agentTool(FirecrawlToolsKind.name, "dev-search"), {
		describe: (call) => {
			const query = readSubjectOrArg(call, "query");
			return query === undefined
				? { kind: "search", verb: messages.message("cardDevSearchFallback") }
				: { kind: "search", verb: messages.message("cardDevSearched", query), object: query };
		},
		running: (call) => {
			const query = readSubjectOrArg(call, "query");
			return query === undefined
				? { kind: "search", verb: messages.message("cardDevSearchingFallback") }
				: { kind: "search", verb: messages.message("cardDevSearching", query), object: query };
		},
		description: readSearchDetails,
		summary: (count, place) => ({ message: messages.message("cardSummaryDevSearch", count, place), count }),
	});

	self.contribute(Translations, messages.translations);
});
