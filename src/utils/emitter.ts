export type Unsubscribe = () => void;

/** Minimal typed event emitter. Listeners are removed by calling the returned function. */
export class Emitter<T> {
	private readonly listeners = new Set<(value: T) => void>();

	on(listener: (value: T) => void): Unsubscribe {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	emit(value: T): void {
		for (const listener of [...this.listeners]) listener(value);
	}

	clear(): void {
		this.listeners.clear();
	}
}
