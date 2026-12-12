import {
  getTournament,
  getTournamentBracket,
  getTournamentBrackets,
  getTournamentParticipants,
  getTournamentResults,
  searchEverything,
  searchFlowrestlingEvents,
  searchTournaments,
} from '../src/lib/opentw/service'

function line(label: string, value: unknown) {
  console.log(`${label}:`, value)
}

const page = await searchTournaments({ team: 'Spokane', state: 'WA' })
const events = page.tournaments
line('search results', `${events.length} of ${page.total ?? '?'} (more: ${page.hasMore})`)
const event = events.find((entry) => entry.name.includes('Spokane Open')) ?? events[0]
if (!event) throw new Error('No tournament found')
line('event', `${event.event_type}/${event.id} ${event.name}`)

const floEvents = await searchFlowrestlingEvents('Creston')
line('flo results', `${floEvents.length} events`)
line('flo first', floEvents[0] && `${floEvents[0].start_date} ${floEvents[0].name} (${floEvents[0].gender ?? '?'})`)
const merged = await searchEverything({ team: 'Creston', state: 'IA' })
line('merged', `${merged.tournaments.length} events, ${merged.floCount} from flo`)
const floEvent = floEvents.find((entry) => entry.name.includes('@'))
if (floEvent) {
  const floParticipants = await getTournamentParticipants(floEvent.event_type, floEvent.id)
  line('flo participants', `${floParticipants.length} for ${floEvent.name}`)
}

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
