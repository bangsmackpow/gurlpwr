import { env } from "cloudflare:workers";
import { buildPushPayload } from "@block65/webcrypto-web-push";
import { deletePushSubscription, listPushSubscriptions } from "./db";

export interface PushMessage {
	title: string;
	body: string;
	url?: string;
	tag?: string;
}

export async function sendPushToHousehold(
	keyHash: string,
	message: PushMessage,
): Promise<number> {
	if (!env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY) return 0;

	const subscriptions = await listPushSubscriptions(keyHash);
	let sent = 0;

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
					return;
				}
				if (response.ok) sent += 1;
			} catch (error) {
				console.error("push failed", error);
			}
		}),
	);

	return sent;
}
