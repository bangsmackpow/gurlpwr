import { useSyncExternalStore } from "react";

export interface LocalStore<T> {
	get: () => T;
	set: (updater: T | ((current: T) => T)) => void;
	subscribe: (listener: () => void) => () => void;
	useStore: <S>(selector: (state: T) => S) => S;
}

export function createLocalStore<T>(
	key: string,
	createInitial: () => T,
): LocalStore<T> {
	let state = createInitial();
	let hydrated = false;
	const listeners = new Set<() => void>();

	const serverState = createInitial();

	const hydrate = () => {
		if (hydrated || typeof window === "undefined") return;
		hydrated = true;
		try {
			const raw = window.localStorage.getItem(key);
			if (raw) {
				const parsed = JSON.parse(raw) as Partial<T>;
				state = { ...state, ...parsed };
			}
		} catch {
			// A corrupt local value should not stop the app from starting.
		}
	};

	const persist = () => {
		if (typeof window === "undefined") return;
		try {
			window.localStorage.setItem(key, JSON.stringify(state));
		} catch {
			// Private browsing and full storage can both reject writes.
		}
	};

	const emit = () => {
		for (const listener of listeners) listener();
	};

	const get = (): T => {
		hydrate();
		return state;
	};

	const set = (updater: T | ((current: T) => T)) => {
		hydrate();
		state =
			typeof updater === "function"
				? (updater as (current: T) => T)(state)
				: updater;
		persist();
		emit();
	};

	const subscribe = (listener: () => void) => {
		hydrate();
		listeners.add(listener);
		return () => listeners.delete(listener);
	};

	const useStore = <S>(selector: (current: T) => S): S =>
		useSyncExternalStore(
			subscribe,
			() => selector(get()),
			() => selector(serverState),
		);

	return { get, set, subscribe, useStore };
}
