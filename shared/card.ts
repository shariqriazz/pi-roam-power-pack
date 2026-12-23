// Shared transcript tool-card argument reader.

import type { CardCall } from "@earendil-works/pi-roam/v1/web/transcript";

/** Reads a non-empty string argument from a tool call's parsed arguments object. */
export function readCardArg(call: CardCall, key: string): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const value = call.args.value[key];
	return typeof value === "string" && value.length > 0 ? value : undefined;
}
