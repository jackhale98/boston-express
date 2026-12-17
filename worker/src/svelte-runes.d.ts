// Type stand-ins so `tsc` can follow the worker's imports into the app's Svelte modules.
declare function $state<T>(initial: T): T;
declare function $state<T>(): T | undefined;
declare namespace $state {
	function snapshot<T>(value: T): T;
	function raw<T>(value: T): T;
}
declare function $derived<T>(value: T): T;
declare namespace $derived {
	function by<T>(fn: () => T): T;
}
declare function $effect(fn: () => void | (() => void)): void;
interface ImportMetaEnv {
	[key: string]: string | undefined;
}
interface ImportMeta {
	readonly env: ImportMetaEnv;
}
declare const localStorage: {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
};
