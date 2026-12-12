import { createStore, set as idbSet } from "idb-keyval";
import { apiGet } from "./api-client";
import { ensureHouseholdKey } from "./app-store";

let installPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

interface BeforeInstallPromptEvent extends Event {
	prompt: () => Promise<void>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const UPDATE_CHECK_INTERVAL = 30 * 60 * 1000;

/** Same database/store the service worker opens directly in `public/sw.js`. */
const swCredentials = createStore("gurlpwr-sw", "credentials");

const updateListeners = new Set<() => void>();
let updateReady = false;
let registration: ServiceWorkerRegistration | null = null;
let lastUpdateCheck = 0;
let reloading = false;

function notifyUpdate(): void {
	for (const listener of updateListeners) listener();
}

function watchInstalling(worker: ServiceWorker): void {
	worker.addEventListener("statechange", () => {
		if (worker.state !== "installed") return;
		// A worker that installs while another one already controls the page is an
		// update, not a first install.
		if (navigator.serviceWorker.controller) {
			updateReady = true;
			notifyUpdate();
		}
	});
}

export function registerServiceWorker(): void {
	if (typeof window === "undefined") return;
	if (!("serviceWorker" in navigator)) return;

	const start = async () => {
		try {
			// `updateViaCache: "none"` keeps a deploy from being masked by the
			// browser's HTTP cache of sw.js.
			const registered = await navigator.serviceWorker.register("/sw.js", {
				updateViaCache: "none",
			});
			registration = registered;

			if (registered.waiting && navigator.serviceWorker.controller) {
				updateReady = true;
				notifyUpdate();
			}
			if (registered.installing) watchInstalling(registered.installing);

			registered.addEventListener("updatefound", () => {
				if (registered.installing) watchInstalling(registered.installing);
			});

			navigator.serviceWorker.addEventListener("controllerchange", () => {
				// Only reload for an update the page asked for, never on first install.
				if (!reloading) return;
				window.location.reload();
			});

			const checkForUpdate = () => {
				if (document.visibilityState !== "visible") return;
				const now = Date.now();
				if (now - lastUpdateCheck < UPDATE_CHECK_INTERVAL) return;
				lastUpdateCheck = now;
				registered.update().catch(() => undefined);
			};
			document.addEventListener("visibilitychange", checkForUpdate);
			checkForUpdate();
		} catch (error) {
			console.warn("Service worker registration failed", error);
		}
	};

	// The load event may already have fired by the time the hydrated app mounts.
	if (document.readyState === "complete") void start();
	else window.addEventListener("load", () => void start(), { once: true });
}

export function subscribeServiceWorker(listener: () => void): () => void {
	updateListeners.add(listener);
	return () => updateListeners.delete(listener);
}

export function serviceWorkerUpdateReady(): boolean {
	return updateReady;
}

export function applyServiceWorkerUpdate(): void {
	const waiting = registration?.waiting;
	if (!waiting) {
		window.location.reload();
		return;
	}
	reloading = true;
	updateReady = false;
	notifyUpdate();
	waiting.postMessage({ type: "SKIP_WAITING" });
}

/**
 * Copy the household key and VAPID key where the service worker can reach them.
 * The worker needs them only to repair a rotated push subscription while no tab
 * is open; localStorage is invisible to it.
 */
export async function mirrorServiceWorkerCredentials(): Promise<void> {
	if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
	try {
		await idbSet("householdKey", ensureHouseholdKey(), swCredentials);
		const config = await apiGet<{ vapidPublicKey?: string }>("/api/config");
		if (config.vapidPublicKey) {
			await idbSet("vapidPublicKey", config.vapidPublicKey, swCredentials);
		}
	} catch {
		// Push self-healing is best effort; never block the app on it.
	}
}

export function initInstallPrompt(): () => void {
	if (typeof window === "undefined") return () => {};
	const onPrompt = (event: Event) => {
		event.preventDefault();
		installPrompt = event as BeforeInstallPromptEvent;
		for (const listener of listeners) listener();
	};
	const onInstalled = () => {
		installPrompt = null;
		for (const listener of listeners) listener();
	};
	window.addEventListener("beforeinstallprompt", onPrompt);
	window.addEventListener("appinstalled", onInstalled);
	return () => {
		window.removeEventListener("beforeinstallprompt", onPrompt);
		window.removeEventListener("appinstalled", onInstalled);
	};
}

export function canInstall(): boolean {
	return installPrompt !== null;
}

export function subscribeInstall(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export async function promptInstall(): Promise<void> {
	if (!installPrompt) return;
	await installPrompt.prompt();
	await installPrompt.userChoice;
	installPrompt = null;
	for (const listener of listeners) listener();
}

export function isStandalone(): boolean {
	if (typeof window === "undefined") return false;
	return (
		window.matchMedia("(display-mode: standalone)").matches ||
		(window.navigator as Navigator & { standalone?: boolean }).standalone ===
			true
	);
}

/** iOS never fires `beforeinstallprompt`; the user must use the share sheet. */
export function isIos(): boolean {
	if (typeof window === "undefined") return false;
	const ua = window.navigator.userAgent;
	return (
		/iphone|ipad|ipod/i.test(ua) ||
		// iPadOS 13+ reports a desktop Mac user agent.
		(window.navigator.maxTouchPoints > 1 && /macintosh/i.test(ua))
	);
}
