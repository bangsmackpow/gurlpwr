import {
  getTournament,
  getTournamentBracket,
  getTournamentBrackets,
  getTournamentParticipants,
  getTournamentResults,
  searchTournaments,
} from '../src/lib/opentw/service'

function line(label: string, value: unknown) {
  console.log(`${label}:`, value)
}

const events = await searchTournaments({ team: 'Spokane', state: 'WA' })
line('search results', events.length)
const event = events.find((entry) => entry.name.includes('Spokane Open')) ?? events[0]
if (!event) throw new Error('No tournament found')
line('event', `${event.event_type}/${event.id} ${event.name}`)

const info = await getTournament(event.event_type, event.id)
line('source', info.source)
line('date', info.start_date)
line('venue', [info.venue_name, info.venue_city, info.venue_state].filter(Boolean).join(', '))

const participants = await getTournamentParticipants(event.event_type, event.id)
line('participants', participants.length)
if (participants.length === 0) {
  console.log('Entry list is not released yet; that is a valid response.')
  process.exit(0)
}

const results = await getTournamentResults(event.event_type, event.id)
line('result weights', results.length)
line('first weight', results[0]?.weight_class)
line('first weight matches', results[0]?.matches.length)

const brackets = await getTournamentBrackets(event.event_type, event.id)
line('brackets', brackets.weights.length)
const first = brackets.weights[0]
if (first) {
  const bracket = await getTournamentBracket(
    event.event_type,
    event.id,
    String(first.weight_id),
  )
  line('bracket source', bracket.source)
  if (bracket.source === 'flowrestling') {
    line('bracket bouts', bracket.bracket.bouts.length)
    line('bracket placements', bracket.bracket.placements.length)
  } else {
    line('bracket html chars', bracket.html.length)
  }
}
