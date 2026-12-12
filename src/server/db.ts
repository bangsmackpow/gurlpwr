import { env } from "cloudflare:workers";

export interface FavoriteRow {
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
}

export interface WatchTeamRow {
	name: string;
	state: string | null;
	createdAt: string;
}

export interface WatchWrestlerRow {
	personKey: string;
	name: string;
	team: string | null;
	gender: string | null;
	level: string | null;
	weight: string | null;
	createdAt: string;
}

export interface HouseholdPayload {
	favorites: FavoriteRow[];
	watchTeams: WatchTeamRow[];
	watchWrestlers: WatchWrestlerRow[];
}

export interface PushSubscriptionRow {
	endpoint: string;
	p256dh: string;
	auth: string;
}

export async function hashHouseholdKey(key: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(key),
	);
	return Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

function now(): string {
	return new Date().toISOString();
}

export async function syncHousehold(
	keyHash: string,
	payload: HouseholdPayload,
): Promise<void> {
	const timestamp = now();
	const statements = [
		env.DB.prepare(
			`INSERT INTO households (key_hash, created_at, last_seen_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key_hash) DO UPDATE SET last_seen_at = excluded.last_seen_at`,
		).bind(keyHash, timestamp, timestamp),
		env.DB.prepare("DELETE FROM favorites WHERE key_hash = ?").bind(keyHash),
		env.DB.prepare("DELETE FROM watch_teams WHERE key_hash = ?").bind(keyHash),
		env.DB.prepare("DELETE FROM watch_wrestlers WHERE key_hash = ?").bind(
			keyHash,
		),
	];

	for (const favorite of payload.favorites) {
		statements.push(
			env.DB.prepare(
				`INSERT INTO favorites (
          key_hash, follow_key, person_key, name, team, tournament_type,
          tournament_id, tournament_name, event_start_date, wrestler_id,
          weight_class, division, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			).bind(
				keyHash,
				favorite.followKey,
				favorite.personKey,
				favorite.name,
				favorite.team,
				favorite.tournamentType,
				favorite.tournamentId,
				favorite.tournamentName,
				favorite.eventStartDate,
				favorite.wrestlerId,
				favorite.weightClass,
				favorite.division,
				favorite.createdAt,
			),
		);
	}

	for (const team of payload.watchTeams) {
		statements.push(
			env.DB.prepare(
				`INSERT INTO watch_teams (key_hash, team_key, name, state, created_at)
         VALUES (?, ?, ?, ?, ?)`,
			).bind(
				keyHash,
				`${team.name.toLowerCase()}|${team.state ?? ""}`,
				team.name,
				team.state,
				team.createdAt,
			),
		);
	}

	for (const wrestler of payload.watchWrestlers) {
		statements.push(
			env.DB.prepare(
				`INSERT INTO watch_wrestlers (
						key_hash, person_key, name, team, gender, level, weight, created_at
					) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			).bind(
				keyHash,
				wrestler.personKey,
				wrestler.name,
				wrestler.team,
				wrestler.gender,
				wrestler.level,
				wrestler.weight,
				wrestler.createdAt,
			),
		);
	}

	await env.DB.batch(statements);
}

export async function loadHousehold(
	keyHash: string,
): Promise<HouseholdPayload> {
	const [favorites, watchTeams, watchWrestlers] = await Promise.all([
		env.DB.prepare(
			`SELECT follow_key, person_key, name, team, tournament_type,
              tournament_id, tournament_name, event_start_date, wrestler_id,
              weight_class, division, created_at
       FROM favorites WHERE key_hash = ? ORDER BY created_at`,
		)
			.bind(keyHash)
			.all<Record<string, string | null>>(),
		env.DB.prepare(
			`SELECT name, state, created_at
       FROM watch_teams WHERE key_hash = ? ORDER BY created_at`,
		)
			.bind(keyHash)
			.all<Record<string, string | null>>(),
		env.DB.prepare(
			`SELECT person_key, name, team, gender, level, weight, created_at
       FROM watch_wrestlers WHERE key_hash = ? ORDER BY created_at`,
		)
			.bind(keyHash)
			.all<Record<string, string | null>>(),
	]);

	return {
		favorites: (favorites.results ?? []).map((row) => ({
			followKey: row.follow_key ?? "",
			personKey: row.person_key ?? "",
			name: row.name ?? "",
			team: row.team,
			tournamentType: row.tournament_type ?? "",
			tournamentId: row.tournament_id ?? "",
			tournamentName: row.tournament_name,
			eventStartDate: row.event_start_date,
			wrestlerId: row.wrestler_id,
			weightClass: row.weight_class,
			division: row.division,
			createdAt: row.created_at ?? "",
		})),
		watchTeams: (watchTeams.results ?? []).map((row) => ({
			name: row.name ?? "",
			state: row.state,
			createdAt: row.created_at ?? "",
		})),
		watchWrestlers: (watchWrestlers.results ?? []).map((row) => ({
			personKey: row.person_key ?? "",
			name: row.name ?? "",
			team: row.team,
			gender: row.gender,
			level: row.level,
			weight: row.weight,
			createdAt: row.created_at ?? "",
		})),
	};
}

export async function savePushSubscription(
	keyHash: string,
	subscription: PushSubscriptionRow,
	userAgent: string | null,
): Promise<void> {
	const timestamp = now();
	await env.DB.prepare(
		`INSERT INTO push_subscriptions (
       key_hash, endpoint, p256dh, auth, user_agent, created_at, last_seen_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       key_hash = excluded.key_hash,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       last_seen_at = excluded.last_seen_at`,
	)
		.bind(
			keyHash,
			subscription.endpoint,
			subscription.p256dh,
			subscription.auth,
			userAgent,
			timestamp,
			timestamp,
		)
		.run();
}

export async function deletePushSubscription(
	keyHash: string,
	endpoint: string,
): Promise<void> {
	await env.DB.prepare(
		"DELETE FROM push_subscriptions WHERE key_hash = ? AND endpoint = ?",
	)
		.bind(keyHash, endpoint)
		.run();
}

export async function listPushSubscriptions(
	keyHash: string,
): Promise<PushSubscriptionRow[]> {
	const rows = await env.DB.prepare(
		`SELECT endpoint, p256dh, auth
     FROM push_subscriptions WHERE key_hash = ?`,
	)
		.bind(keyHash)
		.all<PushSubscriptionRow>();
	return rows.results ?? [];
}

export async function markNotification(
	keyHash: string,
	notificationKey: string,
): Promise<boolean> {
	const result = await env.DB.prepare(
		`INSERT OR IGNORE INTO notifications (key_hash, notification_key, sent_at)
     VALUES (?, ?, ?)`,
	)
		.bind(keyHash, notificationKey, now())
		.run();
	return (result.meta?.changes ?? 0) > 0;
}

export async function saveWrestlerState(
	keyHash: string,
	personKey: string,
	eventKey: string,
	state: {
		nextLabel: string | null;
		nextStatus: string | null;
		lastResult: string | null;
	},
): Promise<void> {
	await env.DB.prepare(
		`INSERT INTO wrestler_state (
       key_hash, person_key, event_key, next_label, next_status, last_result, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key_hash, person_key, event_key) DO UPDATE SET
       next_label = excluded.next_label,
       next_status = excluded.next_status,
       last_result = excluded.last_result,
       updated_at = excluded.updated_at`,
	)
		.bind(
			keyHash,
			personKey,
			eventKey,
			state.nextLabel,
			state.nextStatus,
			state.lastResult,
			now(),
		)
		.run();
}

export async function saveEventCheck(
	keyHash: string,
	eventKey: string,
): Promise<void> {
	await env.DB.prepare(
		`INSERT INTO event_checks (key_hash, event_key, checked_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key_hash, event_key) DO UPDATE SET checked_at = excluded.checked_at`,
	)
		.bind(keyHash, eventKey, now())
		.run();
}

export async function loadEventCheck(
	keyHash: string,
	eventKey: string,
): Promise<string | null> {
	const row = await env.DB.prepare(
		"SELECT checked_at FROM event_checks WHERE key_hash = ? AND event_key = ?",
	)
		.bind(keyHash, eventKey)
		.first<{ checked_at: string }>();
	return row?.checked_at ?? null;
}

export async function loadWrestlerState(
	keyHash: string,
	personKey: string,
	eventKey: string,
): Promise<{
	nextLabel: string | null;
	nextStatus: string | null;
	lastResult: string | null;
} | null> {
	const row = await env.DB.prepare(
		`SELECT next_label, next_status, last_result
     FROM wrestler_state
     WHERE key_hash = ? AND person_key = ? AND event_key = ?`,
	)
		.bind(keyHash, personKey, eventKey)
		.first<Record<string, string | null>>();
	if (!row) return null;
	return {
		nextLabel: row.next_label,
		nextStatus: row.next_status,
		lastResult: row.last_result,
	};
}

export async function upsertDiscoveredEvent(
	keyHash: string,
	event: {
		eventKey: string;
		tournamentType: string;
		tournamentId: string;
		name: string;
		startDate: string | null;
		endDate: string | null;
		venueCity: string | null;
		venueState: string | null;
		source: string;
	},
): Promise<void> {
	const timestamp = now();
	await env.DB.prepare(
		`INSERT INTO discovered_events (
       key_hash, event_key, tournament_type, tournament_id, name, start_date,
       end_date, venue_city, venue_state, source, first_seen_at, last_scanned_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key_hash, event_key) DO UPDATE SET
       name = excluded.name,
       start_date = excluded.start_date,
       end_date = excluded.end_date,
       venue_city = excluded.venue_city,
       venue_state = excluded.venue_state,
       source = excluded.source,
       last_scanned_at = excluded.last_scanned_at`,
	)
		.bind(
			keyHash,
			event.eventKey,
			event.tournamentType,
			event.tournamentId,
			event.name,
			event.startDate,
			event.endDate,
			event.venueCity,
			event.venueState,
			event.source,
			timestamp,
			timestamp,
		)
		.run();
}

export async function listHouseholds(): Promise<string[]> {
	const rows = await env.DB.prepare(
		"SELECT key_hash FROM households ORDER BY last_seen_at DESC LIMIT 500",
	).all<{ key_hash: string }>();
	return (rows.results ?? []).map((row) => row.key_hash);
}

export async function listDiscoveredEvents(keyHash: string): Promise<
	{
		eventKey: string;
		tournamentType: string;
		tournamentId: string;
		name: string;
		startDate: string | null;
		endDate: string | null;
	}[]
> {
	const rows = await env.DB.prepare(
		`SELECT event_key, tournament_type, tournament_id, name, start_date, end_date
     FROM discovered_events WHERE key_hash = ? ORDER BY start_date DESC`,
	)
		.bind(keyHash)
		.all<Record<string, string | null>>();
	return (rows.results ?? []).map((row) => ({
		eventKey: row.event_key ?? "",
		tournamentType: row.tournament_type ?? "",
		tournamentId: row.tournament_id ?? "",
		name: row.name ?? "",
		startDate: row.start_date,
		endDate: row.end_date,
	}));
}
