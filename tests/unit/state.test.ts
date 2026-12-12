import { describe, expect, it, vi } from 'vitest';
import { PinService } from '../../src/services/PinService';
import { AppState } from '../../src/state/AppState';
import { SettingsStore } from '../../src/state/SettingsState';
import { debounce } from '../../src/utils/debounce';

function memoryStore(initial: unknown = null) {
	const persistence = {
		data: initial,
		saves: 0,
		loadData: async () => persistence.data,
		saveData: async (data: unknown) => {
			persistence.saves += 1;
			persistence.data = JSON.parse(JSON.stringify(data));
		},
	};
	return { persistence, store: new SettingsStore(persistence) };
}

describe('SettingsStore', () => {
	it('loads, validates and reports changed keys', async () => {
		const { store } = memoryStore({ compactMode: true, recentLimit: 'x' });
		await store.load();
		expect(store.value.compactMode).toBe(true);
		expect(store.value.recentLimit).toBe(20);

		const listener = vi.fn();
		store.onChange(listener);
		store.update({ compactMode: true });
		expect(listener).not.toHaveBeenCalled();
		store.update({ compactMode: false, cardLayout: 'list' });
		expect(listener).toHaveBeenCalledWith(new Set(['compactMode', 'cardLayout']));
	});

	it('coalesces saves and writes on flush', async () => {
		const { store, persistence } = memoryStore();
		await store.load();
		store.update({ compactMode: true });
		store.update({ showIcons: false });
		expect(persistence.saves).toBe(0);
		await store.flush();
		expect(persistence.saves).toBe(1);
		expect(persistence.data).toMatchObject({ compactMode: true, showIcons: false });
	});

	it('rejects invalid updates through validation', async () => {
		const { store } = memoryStore();
		await store.load();
		store.update({ recentLimit: 9999 });
		expect(store.value.recentLimit).toBe(100);
	});

	it('resets preferences but keeps pins and colors', async () => {
		const { store } = memoryStore({
			compactMode: true,
			pinnedPaths: ['a.md'],
			collectionColors: { Work: 'red' },
		});
		await store.load();
		store.resetPreferences();
		expect(store.value.compactMode).toBe(false);
		expect(store.value.pinnedPaths).toEqual(['a.md']);
		expect(store.value.collectionColors).toEqual({ Work: 'red' });
	});

	it('survives a failing loadData', async () => {
		const store = new SettingsStore({
			loadData: () => Promise.reject(new Error('disk')),
			saveData: async () => {},
		});
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
		await store.load();
		expect(store.value.cardLayout).toBe('grid');
		expect(errors).toHaveBeenCalled();
	});
});

describe('PinService', () => {
	async function setup(pins: string[]) {
		const { store, persistence } = memoryStore({ pinnedPaths: pins });
		await store.load();
		return { pins: new PinService(store), store, persistence };
	}

	it('pins and unpins', async () => {
		const { pins } = await setup([]);
		expect(pins.toggle('a.md')).toBe(true);
		expect(pins.isPinned('a.md')).toBe(true);
		expect(pins.toggle('a.md')).toBe(false);
		expect(pins.getPinnedPaths()).toEqual([]);
	});

	it('follows renamed notes and notes in renamed folders', async () => {
		const { pins } = await setup(['a.md', 'Work/b.md', 'Work/Deep/c.md', 'Workshop/d.md']);
		pins.handleRename('a.md', 'Archive/a.md');
		pins.handleRename('Work', 'Job');
		expect(pins.getPinnedPaths()).toEqual([
			'Archive/a.md',
			'Job/b.md',
			'Job/Deep/c.md',
			'Workshop/d.md',
		]);
	});

	it('is idempotent when Obsidian also reports each child rename', async () => {
		const { pins } = await setup(['Work/b.md']);
		pins.handleRename('Work', 'Job');
		pins.handleRename('Work/b.md', 'Job/b.md');
		expect(pins.getPinnedPaths()).toEqual(['Job/b.md']);
	});

	it('removes pins of deleted notes and restores them if the note comes back', async () => {
		const { pins } = await setup(['a.md', 'b.md', 'c.md']);
		pins.handleDelete('b.md');
		expect(pins.getPinnedPaths()).toEqual(['a.md', 'c.md']);
		pins.handleCreate('b.md');
		expect(pins.getPinnedPaths()).toEqual(['a.md', 'b.md', 'c.md']);
		pins.handleCreate('other.md');
		expect(pins.getPinnedPaths()).toEqual(['a.md', 'b.md', 'c.md']);
	});

	it('removes pins inside a deleted folder', async () => {
		const { pins } = await setup(['Work/a.md', 'Work/Sub/b.md', 'Home/c.md']);
		pins.handleDelete('Work');
		expect(pins.getPinnedPaths()).toEqual(['Home/c.md']);
	});

	it('persists pins', async () => {
		const { pins, store, persistence } = await setup([]);
		pins.pin('x.md');
		await store.flush();
		expect(persistence.data).toMatchObject({ pinnedPaths: ['x.md'] });
	});
});

describe('AppState', () => {
	const initial = {
		selection: { kind: 'collection', path: 'Work/Clients' } as const,
		browsePath: 'Work',
		query: '',
		searchScope: 'vault' as const,
		activeFilePath: 'Work/Clients/a.md',
	};

	it('emits only real changes', () => {
		const state = new AppState(initial);
		const listener = vi.fn();
		state.onChange(listener);
		state.set({ selection: { kind: 'collection', path: 'Work/Clients' } });
		expect(listener).not.toHaveBeenCalled();
		state.set({ query: 'x' });
		expect(listener).toHaveBeenCalledWith(new Set(['query']));
	});

	it('updates references after a folder rename', () => {
		const state = new AppState(initial);
		state.handleRename('Work', 'Job');
		expect(state.value.selection).toEqual({ kind: 'collection', path: 'Job/Clients' });
		expect(state.value.browsePath).toBe('Job');
		expect(state.value.activeFilePath).toBe('Job/Clients/a.md');
	});

	it('falls back to the nearest existing folder after a delete', () => {
		const state = new AppState(initial);
		state.handleDelete('Work/Clients', (path) => path === 'Work');
		expect(state.value.selection).toEqual({ kind: 'collection', path: 'Work' });
		expect(state.value.activeFilePath).toBeNull();
	});

	it('falls back to All notes when no parent remains', () => {
		const state = new AppState(initial);
		state.handleDelete('Work', () => false);
		expect(state.value.selection).toEqual({ kind: 'smart', id: 'all' });
		expect(state.value.browsePath).toBe('');
	});
});

describe('debounce', () => {
	it('runs once with the latest arguments, and supports flush and cancel', async () => {
		const fn = vi.fn();
		const debounced = debounce(fn, 20);
		debounced(1);
		debounced(2);
		expect(debounced.pending).toBe(true);
		debounced.flush();
		expect(fn).toHaveBeenCalledTimes(1);
		expect(fn).toHaveBeenCalledWith(2);
		debounced(3);
		debounced.cancel();
		await new Promise((resolve) => setTimeout(resolve, 40));
		expect(fn).toHaveBeenCalledTimes(1);
	});
});
