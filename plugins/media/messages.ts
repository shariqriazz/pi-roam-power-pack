// English UI and refusal texts for Media understanding.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { mediaPlugin } from "./plugin.ts";

export const messages = mediaPlugin.messages({
	en: {
		kindTitle: "Media understanding",
		tickRead: "View settings",
		tickUse: "Use media tools",
		tickEdit: "Edit settings",
		toolsNote:
			"Optional image zoom and helper-model tools for images, video, and audio. Every tool starts off so unused capabilities add nothing to prompts.",
		toolsHidden: "Disabled here: agents here and below get no media understanding tools.",
		toolViewImage: "View and zoom images",
		toolViewImageLine:
			"Show an image or cropped pixel region directly to the model with a per-conversation view cap.",
		toolAskImage: "Ask helper model about images",
		toolAskImageLine: "Query a vision model and return text without adding pixels to main context.",
		toolAskVideo: "Ask helper model about video",
		toolAskVideoLine: "Analyze a video file with a Gemini multimodal model.",
		toolAskAudio: "Ask helper model about audio",
		toolAskAudioLine: "Transcribe or analyze an audio file with a Gemini multimodal model.",
		modelsHeading: "Helper models and limits",
		imageModelHeading: "Image helper model",
		videoModelHeading: "Video helper model",
		audioModelHeading: "Audio helper model",
		modelsNote:
			"Leave a helper model unset to use the conversation's active model. Video and audio analysis require a Gemini model.",
		maxFileLabel: "Maximum media file size",
		maxViewsLabel: "Max views per image region",
		megabytes: (count: number) => `${formatNumber(count)} MB`,
		viewsCount: (count: number) => (count === 0 ? "Unlimited" : `${formatNumber(count)} views`),
		cardViewImage: (path: string) => `Viewed image ${path}`,
		cardAskImage: (path: string) => `Analyzed image ${path}`,
		cardAskVideo: (path: string) => `Analyzed video ${path}`,
		cardAskAudio: (path: string) => `Analyzed audio ${path}`,
		cardFallback: "Analyzed media",
	},
});
