// Shared transcript tool-card argument and details readers.

import type { CardCall, ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";

/** Reads a non-empty string argument from a tool call's parsed arguments object. */
export function readCardArg(call: CardCall, key: string): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const value = call.args.value[key];
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Reads a non-empty string field from `call.subject`, falling back to parsed tool arguments. */
export function readCardSubjectOrArg(call: CardCall, key: string): string | undefined {
	if (call.subject !== undefined && call.subject !== null && typeof call.subject[key] === "string") {
		return call.subject[key];
	}
	return readCardArg(call, key);
}

/** Narrows `call.details` to a plain key-value record when present. */
export function readCardDetails(call: ToolCall): Record<string, unknown> | undefined {
	if (
		call.details === undefined ||
		call.details === null ||
		typeof call.details !== "object" ||
		Array.isArray(call.details)
	) {
		return undefined;
	}
	return call.details as Record<string, unknown>;
}
