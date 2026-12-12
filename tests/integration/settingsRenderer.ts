/**
 * Draws a declarative settings tab the way Obsidian 1.13+ does, closely
 * enough for tests: groups, lists, controls bound to getControlValue and
 * setControlValue, render callbacks and actions. Hidden items are skipped.
 */
import { Setting } from '../mocks/obsidian';

interface Tab {
	containerEl: HTMLElement;
	getSettingDefinitions(): unknown[];
	getControlValue(key: string): unknown;
	setControlValue(key: string, value: unknown): void | Promise<void>;
}

type Definition = Record<string, unknown> & {
	name?: string;
	desc?: string;
	visible?: boolean | (() => boolean);
	control?: Record<string, unknown> & { type: string; key: string };
	render?: (setting: Setting, group: unknown) => unknown;
	action?: (el: HTMLElement, index: number) => void;
	items?: Definition[];
	heading?: string;
	type?: string;
	emptyState?: string;
	onDelete?: (index: number) => void;
};

export interface RenderedTab {
	headings: string[];
	/** The rendered setting row with this name. */
	row(name: string): Setting;
	names(): string[];
	/** Runs a list's delete affordance for the item at `index`. */
	deleteFromList(heading: string, index: number): void;
	emptyStates: string[];
}

function isVisible(definition: Definition): boolean {
	const { visible } = definition;
	return typeof visible === 'function' ? visible() : visible !== false;
}

export function renderSettings(tab: Tab): RenderedTab {
	Setting.all = [];
	tab.containerEl.empty();
	const headings: string[] = [];
	const emptyStates: string[] = [];
	const lists = new Map<string, Definition>();

	const renderItem = (parent: HTMLElement, definition: Definition, index: number): void => {
		if (!isVisible(definition)) return;
		if (definition.type === 'group' || definition.type === 'list') {
			if (definition.heading) {
				headings.push(definition.heading);
				new Setting(parent).setName(definition.heading).setHeading();
			}
			if (definition.type === 'list') lists.set(definition.heading ?? '', definition);
			const items = definition.items ?? [];
			if (items.length === 0 && definition.emptyState)
				emptyStates.push(definition.emptyState);
			items.forEach((item, i) => renderItem(parent, item, i));
			return;
		}
		const setting = new Setting(parent).setName(definition.name ?? '');
		if (definition.desc) setting.setDesc(definition.desc);
		const { control } = definition;
		if (control) {
			const current = tab.getControlValue(control.key);
			const write = (value: unknown): void => {
				const validate = control.validate as ((v: unknown) => string | void) | undefined;
				const error = validate?.(value);
				if (error) {
					setting.settingEl.setAttribute('data-error', error);
					return;
				}
				setting.settingEl.removeAttribute('data-error');
				void tab.setControlValue(control.key, value);
			};
			switch (control.type) {
				case 'toggle':
					setting.addToggle((c) => c.setValue(current === true).onChange(write));
					break;
				case 'dropdown':
					setting.addDropdown((c) =>
						c
							.addOptions(control.options as Record<string, string>)
							.setValue(String(current))
							.onChange(write),
					);
					break;
				case 'slider':
					setting.addSlider((c) => c.setValue(Number(current)).onChange(write));
					break;
				case 'number':
					setting.addText((c) =>
						c.setValue(String(current)).onChange((value) => write(Number(value))),
					);
					break;
				default:
					setting.addText((c) =>
						c.setValue(typeof current === 'string' ? current : '').onChange(write),
					);
			}
		} else if (definition.render) {
			definition.render(setting, null);
		} else if (definition.action) {
			const action = definition.action;
			setting.settingEl.addClass('is-action');
			setting.settingEl.addEventListener('click', () => action(setting.settingEl, index));
		}
	};

	tab.getSettingDefinitions().forEach((item, index) =>
		renderItem(tab.containerEl, item as Definition, index),
	);

	return {
		headings,
		emptyStates,
		names: () => Setting.all.filter((s) => !s.isHeading).map((s) => s.nameEl.textContent ?? ''),
		row(name) {
			const found = Setting.all.find((s) => !s.isHeading && s.nameEl.textContent === name);
			if (!found) throw new Error(`No setting "${name}"`);
			return found;
		},
		deleteFromList(heading, index) {
			const list = lists.get(heading);
			if (!list?.onDelete) throw new Error(`No list "${heading}"`);
			list.onDelete(index);
		},
	};
}
