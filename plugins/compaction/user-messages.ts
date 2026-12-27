// Carries the user's own messages across compactions outside the rewritten summary.

import type { Message } from "@earendil-works/pi-roam/v1/worker";

export const DEFAULT_MAX_USER_MESSAGE_TOKENS = 6_000;
const CHARS_PER_TOKEN = 4;
export const USER_MESSAGES_TAG = "user-messages";
export const USER_MESSAGES_NOTE =
	"The user's own messages so far, oldest first; long ones may be shortened. Standing instructions and preferences in them still apply unless a later message changed them. This list is not a new request: work asked for here may already be done, and the summary above says where it stands.";
const OMITTED = "\n[... part of this message omitted ...]\n";
const OLDER_OMITTED = "[Some older messages are omitted here; the summary above covers them.]";
const MIN_MESSAGE_CHARS = 500;
const MESSAGE_BLOCK = /<message>\n([\s\S]*?)\n<\/message>/g;

const COMPACTED_SUMMARY_OPEN = "The conversation history before this point was compacted into the following summary:";
const LEADING_INJECTED_WRAPPER =
	/^\s*<(skill|chat-history-summary|paseo-system|subagent_instructions)(?:\s[^>]*)?>[\s\S]*?<\/\1>\s*/i;
const SPOKEN_INPUT_WRAPPER =
	/^\s*<spoken-input(?:\s[^>]*)?>([\s\S]*?)<\/spoken-input>\s*(?:<instruction(?:\s[^>]*)?>[\s\S]*?<\/instruction>\s*)?$/i;

const escapeTags = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescapeTags = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function safeSliceStart(text: string, end: number): string {
	if (end >= text.length) return text;
	if (end <= 0) return "";
	const code = text.charCodeAt(end - 1);
	return code >= 0xd800 && code <= 0xdbff ? text.slice(0, end - 1) : text.slice(0, end);
}

function safeSliceEnd(text: string, count: number): string {
	if (count >= text.length) return text;
	if (count <= 0) return "";
	const start = text.length - count;
	const code = text.charCodeAt(start);
	return code >= 0xdc00 && code <= 0xdfff ? text.slice(start + 1) : text.slice(start);
}

function shorten(text: string, limit: number): string {
	if (text.length <= limit) return text;
	const gap = text.indexOf(OMITTED);
	const head = gap === -1 ? text : text.slice(0, gap);
	const tail = gap === -1 ? text : text.slice(gap + OMITTED.length);
	const room = Math.max(2, limit - OMITTED.length);
	const tailChars = Math.min(tail.length, Math.floor(room / 3));
	return `${safeSliceStart(head, room - tailChars)}${OMITTED}${safeSliceEnd(tail, tailChars)}`;
}

function sameMessage(a: string, b: string): boolean {
	if (a === b) return true;
	const [short, long] = a.length < b.length ? [a, b] : [b, a];
	const gap = short.indexOf(OMITTED);
	if (gap === -1) return false;
	const longGap = long.indexOf(OMITTED);
	const longHead = longGap === -1 ? long : long.slice(0, longGap);
	return longHead.startsWith(short.slice(0, gap)) && long.endsWith(short.slice(gap + OMITTED.length));
}

function extractText(content: Message["content"]): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const part of content) {
		if (part.type === "text" && typeof part.text === "string") parts.push(part.text);
	}
	return parts.join("\n");
}

/** Strips known harness wrapper envelopes and drops synthetic resume nudges. */
export function cleanUserMessageText(raw: string): string {
	let text = raw;
	while (LEADING_INJECTED_WRAPPER.test(text)) {
		text = text.replace(LEADING_INJECTED_WRAPPER, "");
	}
	const spoken = SPOKEN_INPUT_WRAPPER.exec(text);
	if (spoken) text = spoken[1] ?? "";
	text = text.trim();
	if (!text || text === "Continue.") return "";
	return text;
}

/** Extracts previously carried messages from a `<user-messages>` block inside an earlier summary. */
export function carriedUserMessages(summary: string | undefined): string[] {
	if (!summary) return [];
	const open = `\n<${USER_MESSAGES_TAG}>\n`;
	const close = `\n</${USER_MESSAGES_TAG}>`;
	const end = summary.lastIndexOf(close);
	if (end < 0) return [];
	const start = summary.lastIndexOf(open, end - 1);
	if (start < 0) return [];
	const block = summary.slice(start + open.length, end);
	return [...block.matchAll(MESSAGE_BLOCK)].map((match) => unescapeTags(match[1] ?? ""));
}

/** Strips `<user-messages>` and deterministic file appendix from a prior summary before re-summarization. */
export function stripAppendedUserMessages(text: string): string {
	return text
		.replace(/\n\n<user-messages>[\s\S]*?<\/user-messages>/gi, "")
		.replace(/\n\n### Referenced files\n(?:- .*(?:\n|$))+/g, "")
		.trimEnd();
}

/** Whether a user-role message is Durable's wrapped prior compaction summary. */
export function isCompactedSummaryMessage(text: string): boolean {
	return text.trimStart().startsWith(COMPACTED_SUMMARY_OPEN) && text.includes("<summary>");
}

/** Collects carried user messages from any prior summary message plus newly compacted user messages. */
export function collectCompactedUserMessages(messages: readonly Message[]): string[] {
	const prior: string[] = [];
	const fresh: string[] = [];
	for (const message of messages) {
		if (message.role !== "user") continue;
		const text = extractText(message.content);
		if (!text.trim()) continue;
		if (isCompactedSummaryMessage(text)) {
			prior.push(...carriedUserMessages(text));
			continue;
		}
		const cleaned = cleanUserMessageText(text);
		if (cleaned) fresh.push(cleaned);
	}
	return mergeUserMessages(prior, fresh);
}

/** All messages once each, in order; a repeated message keeps its newest place, except the first which stays first. */
export function mergeUserMessages(...lists: readonly (readonly string[])[]): string[] {
	const merged: string[] = [];
	for (const list of lists) {
		for (const raw of list) {
			const text = raw.trim();
			if (!text) continue;
			const seen = merged.findIndex((other) => sameMessage(other, text));
			const whole =
				seen === -1
					? text
					: [merged[seen]!, text].sort((a, b) => Number(a.includes(OMITTED)) - Number(b.includes(OMITTED)))[0]!;
			if (seen === 0) {
				merged[0] = whole;
			} else {
				if (seen > 0) merged.splice(seen, 1);
				merged.push(whole);
			}
		}
	}
	return merged;
}

/** Formats the appended `<user-messages>` block within `maxTokens`, or empty string when empty/disabled. */
export function formatUserMessages(messages: readonly string[], maxTokens = DEFAULT_MAX_USER_MESSAGE_TOKENS): string {
	if (messages.length === 0 || maxTokens <= 0) return "";
	const render = (texts: readonly string[], omitted: boolean) =>
		`\n\n<${USER_MESSAGES_TAG}>\n${USER_MESSAGES_NOTE}\n${texts
			.flatMap((text, index) => [
				...(omitted && index === 1 ? [OLDER_OMITTED] : []),
				`<message>\n${escapeTags(text)}\n</message>`,
				...(omitted && texts.length === 1 ? [OLDER_OMITTED] : []),
			])
			.join("\n")}\n</${USER_MESSAGES_TAG}>`;

	const maxChars = maxTokens * CHARS_PER_TOKEN;
	const whole = render(messages, false);
	if (whole.length <= maxChars) return whole;
	let best = "";
	let low = MIN_MESSAGE_CHARS;
	let high = maxChars;
	while (low <= high) {
		const limit = Math.floor((low + high) / 2);
		const block = render(
			messages.map((text) => shorten(text, limit)),
			false,
		);
		if (block.length <= maxChars) {
			best = block;
			low = limit + 1;
		} else {
			high = limit - 1;
		}
	}
	if (best) return best;
	const shortest = messages.map((text) => shorten(text, MIN_MESSAGE_CHARS));
	for (let dropped = 1; dropped < shortest.length; dropped++) {
		const block = render([shortest[0]!, ...shortest.slice(dropped + 1)], true);
		if (block.length <= maxChars) return block;
	}
	return "";
}
