export interface Match {
  round: number
  roundLabel: string
  homeTeam: string
  awayTeam: string
  homeScore: number | null
  awayScore: number | null
  matchId: number | null
  detailsUrl: string | null
}

export interface StandingsRow {
  position: number
  team: string
  matches: number
  points: number
  bonus: number
  wins: number
  draws: number
  losses: number
  balance: number
}

export interface Competition {
  season: number
  divisionId: number
  url: string
  standings: StandingsRow[]
  matches: Match[]
}

export interface MatchesFile {
  scrapedAt: string
  seasonRange: [number, number]
  divisionRange: [number, number]
  totals: {
    competitions: number
    matches: number
    matchesWithResults: number
  }
  competitions: Competition[]
}

/** A played match enriched with the competition it belongs to. */
export interface PlayedMatch {
  season: number
  divisionId: number
  round: number
  roundLabel: string
  homeTeam: string
  awayTeam: string
  homeScore: number
  awayScore: number
  detailsUrl: string | null
}
