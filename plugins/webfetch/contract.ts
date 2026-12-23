// Shared contract for powerpack.webfetch: per-place tool switches, network policy, and size limits.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { webfetchPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Tools exposed by Web fetch. */
export const WEBFETCH_TOOLS = ["fetch"] as const;

/** A Web fetch tool name. */
export const WebFetchTool = oneOf(...WEBFETCH_TOOLS);
export type WebFetchTool = (typeof WEBFETCH_TOOLS)[number];

/** All switches shown in Settings: the tools plus `manage`. */
export const WEBFETCH_SWITCHES = [...WEBFETCH_TOOLS, MANAGE] as const;
export const WebFetchSwitch = oneOf(...WEBFETCH_SWITCHES);
export type WebFetchSwitch = (typeof WEBFETCH_SWITCHES)[number];

export const Disabled = arr(WebFetchSwitch);

export const DEFAULT_TIMEOUT_SECONDS = 30;
export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

export const TimeoutSeconds = int({ min: 5, max: 120 });
export const MaxBytes = int({ min: 64 * 1024, max: 25 * 1024 * 1024 });

export const WEBFETCH_CHANGE_FIELDS = {
	allowPrivate: opt(bool()),
	timeoutSeconds: opt(TimeoutSeconds),
	maxBytes: opt(MaxBytes),
};

export const WebFetchChange = obj(WEBFETCH_CHANGE_FIELDS);

export const WebFetchValues = obj({
	allowPrivate: bool(),
	timeoutSeconds: TimeoutSeconds,
	maxBytes: MaxBytes,
});
export type WebFetchValues = Static<typeof WebFetchValues>;

export const WebFetchState = obj({
	disabled: Disabled,
	allowPrivate: bool(),
	timeoutSeconds: TimeoutSeconds,
	maxBytes: MaxBytes,
});
export type WebFetchState = Static<typeof WebFetchState>;

export const FIRST_WEBFETCH: WebFetchState = {
	disabled: [],
	allowPrivate: false,
	timeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
	maxBytes: DEFAULT_MAX_BYTES,
};

/**
 * Per-workspace configuration for Web fetch (`powerpack.webfetch.tools`), shown under Settings -> Agent tools.
 * Partial writes (`switchTool`, `configure`) update only the named field inside one transaction.
 */
export const WebFetchToolsKind = webfetchPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: {
		disabled: Disabled,
		allowPrivate: bool(),
		timeoutSeconds: int(),
		maxBytes: int(),
	},
	methods: {
		switchTool: method(obj({ tool: WebFetchSwitch, on: bool() }), Disabled),
		configure: method(WebFetchChange, WebFetchValues),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["disabled", "allowPrivate", "timeoutSeconds", "maxBytes"],
			atLeast: viewer,
		},
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled, ...WEBFETCH_CHANGE_FIELDS }),
	seed: { name: "Web fetch", input: { disabled: [] } },
});

export type WebFetchToolsId = IdOf<typeof WebFetchToolsKind>;
export const WebFetchToolsId = str<WebFetchToolsId>();
