import { Notice } from 'obsidian';
import { SETTINGS_SAVE_DELAY_MS } from '../constants';
import { createDefaultSettings } from '../settings/defaults';
import { USER_DATA_KEYS, type NoteShelfSettings } from '../types/Settings';
import { debounce } from '../utils/debounce';
import { Emitter, type Unsubscribe } from '../utils/emitter';
import { validateSettings } from '../utils/validation';

export type SettingsKey = keyof NoteShelfSettings;

/** Where settings are stored. Implemented by the plugin via loadData/saveData. */
export interface SettingsPersistence {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
}

function valuesEqual(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Holds the validated settings, notifies listeners about changed keys, and
 * persists changes with a short debounce so rapid updates cause one write.
 */
export class SettingsStore {
	private current: NoteShelfSettings = createDefaultSettings();
	private readonly changes = new Emitter<ReadonlySet<SettingsKey>>();
	private readonly saveSoon = debounce(() => {
		void this.saveNow();
	}, SETTINGS_SAVE_DELAY_MS);

	constructor(private readonly persistence: SettingsPersistence) {}

	get value(): Readonly<NoteShelfSettings> {
		return this.current;
	}

	onChange(listener: (keys: ReadonlySet<SettingsKey>) => void): Unsubscribe {
		return this.changes.on(listener);
	}

	async load(): Promise<void> {
		let raw: unknown = null;
		try {
			raw = await this.persistence.loadData();
		} catch (error) {
			console.error('NoteShelf: could not read saved settings; using defaults.', error);
			new Notice('NoteShelf could not read its saved settings and is using the defaults.');
		}
		this.current = validateSettings(raw);
	}

	/** Re-reads settings from disk, for example after a sync service changed them. */
	async reload(): Promise<void> {
		const previous = this.current;
		await this.load();
		this.emitDiff(previous, this.current);
	}

	update(patch: Partial<NoteShelfSettings>): void {
		const previous = this.current;
		const next = validateSettings({ ...previous, ...patch });
		if (this.emitDiff(previous, next, next)) this.saveSoon();
	}

	/** Restores default preferences while keeping pinned notes and collection colors. */
	resetPreferences(): void {
		const defaults = createDefaultSettings();
		const kept: Partial<NoteShelfSettings> = {};
		for (const key of USER_DATA_KEYS) Object.assign(kept, { [key]: this.current[key] });
		this.update({ ...defaults, ...kept });
	}

	async saveNow(): Promise<void> {
		this.saveSoon.cancel();
		try {
			await this.persistence.saveData(this.current);
		} catch (error) {
			console.error('NoteShelf: could not save settings.', error);
			new Notice(
				'NoteShelf could not save its settings. Your changes may be lost after restarting.',
			);
		}
	}

	/** Writes any pending change immediately. Called when the plugin unloads. */
	async flush(): Promise<void> {
		if (this.saveSoon.pending) await this.saveNow();
	}

	private emitDiff(
		previous: NoteShelfSettings,
		next: NoteShelfSettings,
		assign?: NoteShelfSettings,
	): boolean {
		const changed = new Set<SettingsKey>();
		for (const key of Object.keys(next) as SettingsKey[]) {
			if (!valuesEqual(previous[key], next[key])) changed.add(key);
		}
		if (changed.size === 0) return false;
		if (assign) this.current = assign;
		this.changes.emit(changed);
		return true;
	}
}
