/**
 * Fixture checks for the FloWrestling readers.
 *
 *   npx tsx --test tests/parser-checks.test.ts
 *
 * These guard the parsers that broke silently before: the search mapping, the
 * participant record mapping (weight/grade used to come from the wrong cells),
 * the dual result cards, and the truncation rule behind the 100-row render cap.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
	floSearchTournament,
	matchFromCard,
	participantFromRecord,
} from "../src/lib/opentw/flowrestling";

const fixture = JSON.parse(
	readFileSync(new URL("./fixtures/flo.json", import.meta.url), "utf8"),
) as {
	searchItem: Parameters<typeof floSearchTournament>[0];
	participantRecord: Parameters<typeof participantFromRecord>[0];
	resultCard: Parameters<typeof matchFromCard>[0];
	participantsRsc: string;
};

test("search hit maps to a flo event with division hints", () => {
	const tournament = floSearchTournament(fixture.searchItem);
	assert.ok(tournament, "mapping returned null");
	assert.equal(tournament.id, 16559577);
	assert.equal(tournament.event_type, "flo");
	assert.equal(tournament.name, "Creston @ Glenwood");
	assert.equal(tournament.source, "flowrestling");
	assert.equal(tournament.start_date, "2026-12-10");
	assert.equal(tournament.venue_city, "Glenwood");
	assert.equal(tournament.venue_state, "IA");
	assert.equal(tournament.gender, "girls");
	assert.equal(tournament.level, "high school");
});

test("participant record uses structured fields, not table cells", () => {
	const participant = participantFromRecord(fixture.participantRecord);
	assert.ok(participant);
	assert.equal(participant.name, "Lydia Williams");
	assert.equal(participant.team, "Creston");
	assert.equal(participant.weight_class, "190");
	assert.equal(participant.grade, "HS Junior");
	assert.equal(participant.placement, "6");
	// The bracket URL uses this id, so favourites keep resolving.
	assert.equal(participant.id, "dc373da1-7ae8-5a07-972d-b488140db013");
});

test("dual result card picks the competitor marked W", () => {
	const match = matchFromCard(fixture.resultCard);
	assert.ok(match);
	assert.equal(match.weight_class, "115");
	assert.equal(match.winner?.name, "Mailey Heckman");
	assert.equal(match.winner?.team, "Creston");
	assert.equal(match.loser?.name, "Rylee Etter");
	assert.equal(match.win_type, "fall");
	assert.equal(match.winner_score, 3);
	assert.equal(match.loser_score, 0);
	assert.equal(match.time, "0:37");
});

test("participant payload total exposes the 100-row cap", () => {
	// getParticipantPage compares the rendered rows against `total`; the fixture
	// is a one-record page from a 115-entry event, which must read as truncated.
	const rsc = fixture.participantsRsc;
	const total = Number(/"total":(\d+)/.exec(rsc)?.[1]);
	assert.equal(total, 115);
	const rows = (rsc.match(/"firstName":/g) ?? []).length;
	assert.ok(rows < total, "fixture must represent a truncated page");
});
