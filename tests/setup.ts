/**
 * Obsidian extends DOM prototypes with helpers such as createDiv and addClass.
 * These polyfills reproduce the behavior NoteShelf relies on, for tests only.
 */
import { createRequire } from 'node:module';
import { afterEach } from 'vitest';
import { Menu, Modal, Notice } from './mocks/obsidian';

type AttrValue = string | number | boolean | null;
interface DomInfo {
	cls?: string | string[];
	text?: string;
	attr?: Record<string, AttrValue>;
	title?: string;
	type?: string;
	value?: string;
	placeholder?: string;
}

function applyInfo(el: HTMLElement, info?: DomInfo | string): void {
	if (info === undefined) return;
	if (typeof info === 'string') {
		el.className = info;
		return;
	}
	if (info.cls) {
		const classes = Array.isArray(info.cls) ? info.cls : info.cls.split(' ');
		el.classList.add(...classes.filter(Boolean));
	}
	if (info.text !== undefined) el.textContent = info.text;
	if (info.title !== undefined) el.title = info.title;
	if (info.type !== undefined) el.setAttribute('type', info.type);
	if (info.value !== undefined) (el as HTMLInputElement).value = info.value;
	if (info.placeholder !== undefined) el.setAttribute('placeholder', info.placeholder);
	for (const [key, value] of Object.entries(info.attr ?? {})) {
		if (value === null || value === false) el.removeAttribute(key);
		else el.setAttribute(key, String(value));
	}
}

function createElIn<K extends keyof HTMLElementTagNameMap>(
	parent: Node | null,
	tag: K,
	info?: DomInfo | string,
	callback?: (el: HTMLElementTagNameMap[K]) => void,
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	applyInfo(el, info);
	parent?.appendChild(el);
	callback?.(el);
	return el;
}

const proto = Node.prototype as unknown as Record<string, unknown>;
const elementProto = HTMLElement.prototype as unknown as Record<string, unknown>;

Object.assign(proto, {
	createEl(
		this: Node,
		tag: keyof HTMLElementTagNameMap,
		info?: DomInfo,
		cb?: (el: HTMLElement) => void,
	) {
		return createElIn(this, tag, info, cb);
	},
	createDiv(this: Node, info?: DomInfo, cb?: (el: HTMLElement) => void) {
		return createElIn(this, 'div', info, cb);
	},
	createSpan(this: Node, info?: DomInfo, cb?: (el: HTMLElement) => void) {
		return createElIn(this, 'span', info, cb);
	},
	empty(this: Node) {
		while (this.firstChild) this.removeChild(this.firstChild);
	},
	appendText(this: Node, text: string) {
		this.appendChild(document.createTextNode(text));
	},
	instanceOf(this: Node, type: new () => unknown) {
		return this instanceof type;
	},
});

Object.assign(elementProto, {
	setText(this: HTMLElement, text: string) {
		this.textContent = text;
	},
	addClass(this: HTMLElement, ...classes: string[]) {
		this.classList.add(...classes);
	},
	removeClass(this: HTMLElement, ...classes: string[]) {
		this.classList.remove(...classes);
	},
	toggleClass(this: HTMLElement, cls: string, value: boolean) {
		this.classList.toggle(cls, value);
	},
	hasClass(this: HTMLElement, cls: string) {
		return this.classList.contains(cls);
	},
	setAttr(this: HTMLElement, name: string, value: AttrValue) {
		if (value === null) this.removeAttribute(name);
		else this.setAttribute(name, String(value));
	},
	getAttr(this: HTMLElement, name: string) {
		return this.getAttribute(name);
	},
});

Object.assign(globalThis, {
	createEl: (tag: keyof HTMLElementTagNameMap, info?: DomInfo) => createElIn(null, tag, info),
	createDiv: (info?: DomInfo) => createElIn(null, 'div', info),
	createSpan: (info?: DomInfo) => createElIn(null, 'span', info),
	activeDocument: document,
	activeWindow: window,
});

/**
 * happy-dom has no layout engine, so a real IntersectionObserver never fires.
 * This stand-in reports every observed element as visible on the next tick.
 */
class VisibleIntersectionObserver {
	private readonly targets = new Set<Element>();
	constructor(private readonly callback: IntersectionObserverCallback) {}
	observe(target: Element): void {
		this.targets.add(target);
		setTimeout(() => {
			if (!this.targets.has(target)) return;
			const entry = {
				target,
				isIntersecting: true,
				intersectionRatio: 1,
			} as IntersectionObserverEntry;
			this.callback([entry], this as unknown as IntersectionObserver);
		}, 0);
	}
	unobserve(target: Element): void {
		this.targets.delete(target);
	}
	disconnect(): void {
		this.targets.clear();
	}
	takeRecords(): IntersectionObserverEntry[] {
		return [];
	}
}
Object.assign(globalThis, { IntersectionObserver: VisibleIntersectionObserver });
Object.assign(window, { IntersectionObserver: VisibleIntersectionObserver });

// Obsidian's desktop renderer exposes Node's require on window.
Object.assign(window, { require: createRequire(import.meta.url) });

afterEach(() => {
	Notice.messages.length = 0;
	Menu.last = null;
	Modal.closeAll();
	document.body.empty();
});
