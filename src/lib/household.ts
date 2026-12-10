import { apiGet, apiPost } from "./api-client";
import { appStore, followKey, getAppState, setPushEnabled } from "./app-store";

let timer: ReturnType<typeof setTimeout> | undefined;
let lastFingerprint = "";
let initialized = false;

function payload() {
	const state = getAppState();
	return {
		favorites: state.favorites.map((favorite) => ({
			followKey: followKey(
				favorite.personKey,
				favorite.tournamentType,
				favorite.tournamentId,
			),
			personKey: favorite.personKey,
			name: favorite.name,
			team: favorite.team,
			tournamentType: favorite.tournamentType,
			tournamentId: String(favorite.tournamentId),
			tournamentName: favorite.tournamentName,
			eventStartDate: favorite.eventStartDate,
			wrestlerId: favorite.wrestlerId,
			weightClass: favorite.weightClass,
			division: favorite.division,
			createdAt: favorite.createdAt,
		})),
		watchTeams: state.watchTeams,
		watchWrestlers: state.watchWrestlers,
	};
}

function fingerprint(): string {
	const state = getAppState();
	return JSON.stringify({
		key: state.householdKey,
		favorites: state.favorites,
		watchTeams: state.watchTeams,
		watchWrestlers: state.watchWrestlers,
	});
}

export async function syncHousehold(): Promise<void> {
	if (typeof window === "undefined") return;
	try {
		await apiPost("/api/household", payload());
		const state = getAppState();
		appStore.set({ ...state, lastSyncAt: new Date().toISOString() });
	} catch (error) {
		console.warn("Household sync failed", error);
	}
}

export function initHouseholdSync(): () => void {
	if (typeof window === "undefined" || initialized) return () => {};
	initialized = true;

	const update = () => {
		const next = fingerprint();
		if (next === lastFingerprint) return;
		lastFingerprint = next;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			void syncHousehold();
		}, 1500);
	};

	update();
	return appStore.subscribe(update);
}

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
	const padding = "=".repeat((4 - (value.length % 4)) % 4);
	const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
	const raw = window.atob(base64);
	const bytes = new Uint8Array(new ArrayBuffer(raw.length));
	for (let index = 0; index < raw.length; index += 1) {
		bytes[index] = raw.charCodeAt(index);
	}
	return bytes;
}

export async function enablePushNotifications(): Promise<void> {
	if (typeof window === "undefined") throw new Error("Push needs a browser");
	if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
		throw new Error("This browser does not support Web Push");
	}
	if (!window.isSecureContext) {
		throw new Error("Push notifications require HTTPS");
	}

	const permission = await Notification.requestPermission();
	if (permission !== "granted") {
		throw new Error("Notification permission was not granted");
	}

	const [config, registration] = await Promise.all([
		apiGet<{ vapidPublicKey: string }>("/api/config"),
		navigator.serviceWorker.ready,
	]);
	if (!config.vapidPublicKey) {
		throw new Error("The server has no VAPID public key configured");
	}

	const existing = await registration.pushManager.getSubscription();
	const subscription =
		existing ??
		(await registration.pushManager.subscribe({
			userVisibleOnly: true,
			applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey),
		}));

	await apiPost("/api/push/subscribe", {
		subscription: subscription.toJSON(),
	});
	setPushEnabled(true);
	await syncHousehold();
}

export async function disablePushNotifications(): Promise<void> {
	if (typeof window === "undefined") return;
	const registration = await navigator.serviceWorker.ready;
	const subscription = await registration.pushManager.getSubscription();
	if (subscription) {
		await apiPost("/api/push/unsubscribe", {
			endpoint: subscription.endpoint,
		}).catch(() => undefined);
		await subscription.unsubscribe();
	}
	setPushEnabled(false);
}
