export interface Debounced<Args extends unknown[]> {
	(...args: Args): void;
	/** Drops a pending call. */
	cancel(): void;
	/** Runs a pending call immediately. */
	flush(): void;
	readonly pending: boolean;
}

/** Trailing-edge debounce with cancel and flush. */
export function debounce<Args extends unknown[]>(
	fn: (...args: Args) => void,
	waitMs: number,
): Debounced<Args> {
	let timer: number | null = null;
	let lastArgs: Args | null = null;

	const run = (): void => {
		timer = null;
		const args = lastArgs;
		lastArgs = null;
		if (args) fn(...args);
	};

	const debounced = ((...args: Args): void => {
		lastArgs = args;
		if (timer !== null) window.clearTimeout(timer);
		timer = window.setTimeout(run, waitMs);
	}) as Debounced<Args>;

	debounced.cancel = (): void => {
		if (timer !== null) window.clearTimeout(timer);
		timer = null;
		lastArgs = null;
	};
	debounced.flush = (): void => {
		if (timer === null) return;
		window.clearTimeout(timer);
		run();
	};
	Object.defineProperty(debounced, 'pending', { get: () => timer !== null });
	return debounced;
}
