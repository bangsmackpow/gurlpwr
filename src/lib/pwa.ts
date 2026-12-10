let installPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

interface BeforeInstallPromptEvent extends Event {
	prompt: () => Promise<void>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function registerServiceWorker(): void {
	if (typeof window === "undefined") return;
	if (!("serviceWorker" in navigator)) return;

	const register = () => {
		navigator.serviceWorker.register("/sw.js").catch((error) => {
			console.warn("Service worker registration failed", error);
		});
	};

	// The load event may already have fired by the time the hydrated app mounts.
	if (document.readyState === "complete") register();
	else window.addEventListener("load", register, { once: true });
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
