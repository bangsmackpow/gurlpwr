import { env } from "cloudflare:workers";
import { buildPushPayload } from "@block65/webcrypto-web-push";
import { deletePushSubscription, listPushSubscriptions } from "./db";

export interface PushMessage {
	title: string;
	body: string;
	url?: string;
	tag?: string;
}

export interface PushDelivery {
	/** Subscriptions stored for the household. */
	attempted: number;
	/** Accepted by the browser's push service. */
	sent: number;
	/** Endpoints the push service reported as gone (404/410); rows deleted. */
	pruned: number;
	/** Rejected for any other reason, or threw. */
	failed: number;
}

export async function deliverPush(
	keyHash: string,
	message: PushMessage,
): Promise<PushDelivery> {
	const delivery: PushDelivery = {
		attempted: 0,
		sent: 0,
		pruned: 0,
		failed: 0,
	};
	if (!env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY) return delivery;

	const subscriptions = await listPushSubscriptions(keyHash);
	delivery.attempted = subscriptions.length;

	await Promise.all(
		subscriptions.map(async (subscription) => {
			try {
				const payload = await buildPushPayload(
					{
						data: JSON.stringify(message),
						options: { ttl: 300 },
					},
					{
						endpoint: subscription.endpoint,
						expirationTime: null,
						keys: {
							p256dh: subscription.p256dh,
							auth: subscription.auth,
						},
					},
					{
						subject: env.VAPID_SUBJECT,
						publicKey: env.VAPID_PUBLIC_KEY,
						privateKey: env.VAPID_PRIVATE_KEY,
					},
				);
				const response = await fetch(subscription.endpoint, payload);
				if (response.status === 404 || response.status === 410) {
					await deletePushSubscription(keyHash, subscription.endpoint);
					delivery.pruned += 1;
					return;
				}
				if (response.ok) {
					delivery.sent += 1;
					return;
				}
				delivery.failed += 1;
				console.error(
					"push rejected",
					response.status,
					subscriberLabel(subscription.endpoint),
				);
			} catch (error) {
				delivery.failed += 1;
				console.error("push failed", error);
			}
		}),
	);

	return delivery;
}

function subscriberLabel(endpoint: string): string {
	try {
		return new URL(endpoint).host;
	} catch {
		return "unknown endpoint";
	}
}

export async function sendPushToHousehold(
	keyHash: string,
	message: PushMessage,
): Promise<number> {
	return (await deliverPush(keyHash, message)).sent;
}
