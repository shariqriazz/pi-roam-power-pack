// Shared helper for waiting on a held Chord reference to leave `loading` during a guarded tool call.

import { type Context, type NativeWatchable, type RefState, until } from "@earendil-works/pi-roam/v1";

/** Waits until `state` leaves `loading`, rejecting only when `context` aborts. */
export async function waitSettled(state: NativeWatchable<RefState>, context: Context): Promise<void> {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}
