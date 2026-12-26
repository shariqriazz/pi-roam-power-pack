// English UI and refusal texts for Smart compaction.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { compactionPlugin } from "./plugin.ts";

export const messages = compactionPlugin.messages({
	en: {
		kindTitle: "Smart compaction",
		tickRead: "View settings",
		tickUse: "Apply smart compaction",
		tickEdit: "Edit settings",
		settingsNote:
			"Replaces default compaction with a verified six-section checkpoint that preserves files and key identifiers, falling back safely to default compaction if summarization fails.",
		hiddenLine: "Disabled here: agents here and below use default compaction.",
		structuredLabel: "Structured checkpoints",
		structuredLine:
			"Summarize older context into Goal, Constraints, Progress, Key Decisions, Next Steps, and Critical Context.",
		autoLabel: "Automatic compaction",
		autoLine: "Automatically compact when a conversation approaches the context threshold.",
		thresholdsHeading: "Thresholds and model",
		reserveLabel: "Reserve tokens",
		keepRecentLabel: "Keep recent tokens",
		backgroundLabel: "Background trigger margin",
		userMessagesLabel: "Carried user messages budget",
		customModelNote:
			"Optional compaction model preference (used when active in the session; otherwise falls back to the conversation's current model).",
		tokens: (count: number) => `${formatNumber(count)} tokens`,
	},
});
