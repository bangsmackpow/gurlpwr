import { env } from "cloudflare:workers";
import { ApiError, errorMessage } from "#/lib/opentw/errors";
import {
	assertEventType,
	getTournament,
	getTournamentBracket,
	getTournamentBrackets,
	getTournamentClasses,
	getTournamentMatches,
	getTournamentParticipantPage,
	getTournamentResults,
	getTournamentRoundOptions,
	getTournamentRoundResults,
	getTournamentScores,
	getTournamentTeams,
	getTournamentWeights,
	parseTournamentId,
	searchEverything,
	searchTournamentParticipants,
} from "#/lib/opentw/service";
import type { TournamentSearchMeta } from "#/lib/opentw/types";
import { scanHousehold } from "./cron";
import {
	deletePushSubscription,
	hashHouseholdKey,
	listDiscoveredEvents,
	loadHousehold,
	savePushSubscription,
	syncHousehold,
} from "./db";
import { deliverPush } from "./push";

const JSON_HEADERS = {
	"content-type": "application/json; charset=utf-8",
	"access-control-allow-origin": "*",
	"access-control-allow-headers": "content-type, x-household-key",
	"access-control-allow-methods": "GET, POST, OPTIONS",
};

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: JSON_HEADERS,
	});
}

function envelope(data: unknown, status = 200, meta?: unknown): Response {
	return json(
		meta === undefined ? { ok: true, data } : { ok: true, data, meta },
		status,
	);
}

function failure(error: unknown): Response {
	const status = error instanceof ApiError ? error.status : 502;
	return json(
		{
			ok: false,
			data: null,
			error:
				status >= 500
					? `Could not read the upstream response (${errorMessage(error)})`
					: errorMessage(error),
		},
		status,
	);
}

async function householdKey(request: Request): Promise<string> {
	const key = request.headers.get("x-household-key")?.trim();
	if (!key || key.length < 16) {
		throw new ApiError("Missing x-household-key header", 400);
	}
	return hashHouseholdKey(key);
}

function queryValue(url: URL, key: string): string | undefined {
	const value = url.searchParams.get(key);
	return value === null || value === "" ? undefined : value;
}

export async function handleApi(
	request: Request,
	splat: string,
): Promise<Response> {
	if (request.method === "OPTIONS") {
		return new Response(null, { status: 204, headers: JSON_HEADERS });
	}

	const url = new URL(request.url);
	const segments = splat.split("/").filter(Boolean);

	try {
		if (segments.length === 0) {
			return envelope({ name: "gurlpwr", version: "0.1.0" });
		}

		if (segments[0] === "health") {
			return envelope({ status: "ok", time: new Date().toISOString() });
		}

		if (segments[0] === "config") {
			return envelope({ vapidPublicKey: env.VAPID_PUBLIC_KEY });
		}

		if (segments[0] === "household") {
			const keyHash = await householdKey(request);
			if (request.method === "GET") {
				return envelope(await loadHousehold(keyHash));
			}
			if (request.method === "POST") {
				const body = (await request.json()) as {
					favorites?: {
						followKey: string;
						personKey: string;
						name: string;
						team: string | null;
						tournamentType: string;
						tournamentId: string;
						tournamentName: string | null;
						eventStartDate: string | null;
						wrestlerId: string | null;
						weightClass: string | null;
						division: string | null;
						createdAt: string;
					}[];
					watchTeams?: {
						name: string;
						state: string | null;
						createdAt: string;
					}[];
					watchWrestlers?: {
						personKey: string;
						name: string;
						team: string | null;
						gender: string | null;
						level: string | null;
						weight: string | null;
						createdAt: string;
					}[];
				};
				await syncHousehold(keyHash, {
					favorites: body.favorites ?? [],
					watchTeams: body.watchTeams ?? [],
					watchWrestlers: body.watchWrestlers ?? [],
				});
				return envelope({ syncedAt: new Date().toISOString() });
			}
			return json({ ok: false, data: null, error: "Method not allowed" }, 405);
		}

		if (segments[0] === "discovered" && request.method === "GET") {
			const keyHash = await householdKey(request);
			return envelope(await listDiscoveredEvents(keyHash));
		}

		if (segments[0] === "scan" && request.method === "POST") {
			const keyHash = await householdKey(request);
			await scanHousehold(keyHash, true);
			return envelope({ scannedAt: new Date().toISOString() });
		}

		if (segments[0] === "push") {
			const keyHash = await householdKey(request);
			if (segments[1] === "subscribe" && request.method === "POST") {
				const body = (await request.json()) as {
					subscription?: {
						endpoint?: string;
						keys?: { p256dh?: string; auth?: string };
					};
				};
				const subscription = body.subscription;
				if (
					!subscription?.endpoint ||
					!subscription.keys?.p256dh ||
					!subscription.keys.auth
				) {
					throw new ApiError("Invalid push subscription", 400);
				}
				await savePushSubscription(
					keyHash,
					{
						endpoint: subscription.endpoint,
						p256dh: subscription.keys.p256dh,
						auth: subscription.keys.auth,
					},
					request.headers.get("user-agent"),
				);
				return envelope({ subscribed: true });
			}
			if (segments[1] === "test" && request.method === "POST") {
				const delivery = await deliverPush(keyHash, {
					title: "gurlpwr test",
					body: "Push is working. Mat calls and results will land here.",
					url: "/settings",
					tag: "gurlpwr-test",
				});
				if (delivery.attempted === 0) {
					throw new ApiError(
						"No device is subscribed to push yet. Enable push on this device first.",
						400,
					);
				}
				return envelope(delivery);
			}
			if (segments[1] === "unsubscribe" && request.method === "POST") {
				const body = (await request.json()) as { endpoint?: string };
				if (!body.endpoint) throw new ApiError("Missing endpoint", 400);
				await deletePushSubscription(keyHash, body.endpoint);
				return envelope({ subscribed: false });
			}
			return json({ ok: false, data: null, error: "Not found" }, 404);
		}

		if (segments[0] === "tournaments") {
			if (segments.length === 1) {
				const pageValue = queryValue(url, "page");
				const page = pageValue ? Number.parseInt(pageValue, 10) : 0;
				if (Number.isNaN(page) || page < 0) {
					throw new ApiError("page must be a non-negative integer", 400);
				}
				const result = await searchEverything({
					query: queryValue(url, "query") ?? queryValue(url, "q"),
					team: queryValue(url, "team"),
					state: queryValue(url, "state"),
					startDate: queryValue(url, "start"),
					endDate: queryValue(url, "end"),
					firstName: queryValue(url, "firstName"),
					lastName: queryValue(url, "lastName"),
					city: queryValue(url, "city"),
					page,
				});
				return envelope(result.tournaments, 200, {
					page: result.page,
					total: result.total,
					hasMore: result.hasMore,
					floCount: result.floCount,
					floTerm: result.floTerm,
				} satisfies TournamentSearchMeta);
			}

			const type = assertEventType(segments[1]);
			const tournamentId = parseTournamentId(segments[2] ?? "");
			const resource = segments[3];

			if (!resource) {
				return envelope(await getTournament(type, tournamentId));
			}

			switch (resource) {
				case "matches":
					return envelope(await getTournamentMatches(type, tournamentId));
				case "teams":
					return envelope(await getTournamentTeams(type, tournamentId));
				case "wrestlers": {
					const team = queryValue(url, "team");
					const weight = queryValue(url, "weight");
					const search = queryValue(url, "search");

					if (search) {
						const matches = await searchTournamentParticipants(
							type,
							tournamentId,
							search,
						);
						return envelope(
							matches.filter(
								(participant) =>
									(!team || String(participant.team_id) === team) &&
									(!weight || String(participant.weight_class_id) === weight),
							),
							200,
							{
								total: matches.length,
								truncated: false,
								search,
							},
						);
					}

					const page = await getTournamentParticipantPage(type, tournamentId);
					return envelope(
						page.participants.filter(
							(participant) =>
								(!team || String(participant.team_id) === team) &&
								(!weight || String(participant.weight_class_id) === weight),
						),
						200,
						{
							total: page.total ?? page.participants.length,
							truncated:
								page.total !== null && page.total > page.participants.length,
						},
					);
				}
				case "weights":
					return envelope(await getTournamentWeights(type, tournamentId));
				case "classes":
					return envelope(await getTournamentClasses(type, tournamentId));
				case "results":
					return envelope(await getTournamentResults(type, tournamentId));
				case "team-scores":
					return envelope(await getTournamentScores(type, tournamentId));
				case "rounds": {
					if (segments[4] === "results") {
						return envelope(
							await getTournamentRoundResults(
								type,
								tournamentId,
								queryValue(url, "round"),
								queryValue(url, "weight"),
							),
						);
					}
					return envelope(await getTournamentRoundOptions(type, tournamentId));
				}
				case "brackets": {
					if (segments[4]) {
						const pages = queryValue(url, "pages")
							?.split(",")
							.map((value) => Number.parseInt(value, 10))
							.filter((value) => !Number.isNaN(value));
						return envelope(
							await getTournamentBracket(
								type,
								tournamentId,
								segments[4],
								pages,
							),
						);
					}
					return envelope(await getTournamentBrackets(type, tournamentId));
				}
				default:
					return json(
						{ ok: false, data: null, error: `Unknown resource '${resource}'` },
						404,
					);
			}
		}

		return json({ ok: false, data: null, error: "Not found" }, 404);
	} catch (error) {
		return failure(error);
	}
}
