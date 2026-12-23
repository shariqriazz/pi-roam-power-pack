// Shared switch-ordering helpers for AgentTools plugins.

/** Returns unique disabled switch names ordered by the kind's declared switch order. */
export function inKindOrder<T extends string>(names: readonly T[], order: readonly T[]): T[] {
	const set = new Set(names);
	return order.filter((name) => set.has(name));
}

/** Toggles one switch name in a disabled list and returns the next disabled array. */
export function toggleDisabled<T extends string>(disabled: readonly T[], name: T, on: boolean): T[] {
	return on
		? disabled.filter((entry) => entry !== name)
		: disabled.includes(name)
			? [...disabled]
			: [...disabled, name];
}
