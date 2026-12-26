// Shared ModelChoice cloning and watch-key helpers.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";

/**
 * Copies plain JSON fields from a ModelChoice.
 * Required inside Chord `thingValue.update((current) => ...)` so live transaction draft proxies never escape.
 */
export function cloneModelChoice(choice: ModelChoice | null): ModelChoice | null {
	return choice === null ? null : { provider: choice.provider, model: choice.model, thinking: choice.thinking };
}

/** Stable string key for watching ModelChoice changes in `againWhen`. */
export function modelChoiceKey(choice: ModelChoice | null): string {
	return choice === null ? "" : `${choice.provider}/${choice.model}:${choice.thinking}`;
}
