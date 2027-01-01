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
  matchId: number | null
}

export interface LineupRider {
  number: number | null
  rider: string | null
  results: (string | null)[]
  total: string | null
  averagePerHeat: number | null
}

export interface ProgramTeam {
  name: string | null
  score: number | null
  riders: LineupRider[]
}

export type HelmetColor = 'red' | 'blue' | 'white' | 'yellow'

export interface HeatRider {
  number: number | null
  helmet?: HelmetColor
  rider: string | null
  substitute: string | null
  result: string | null
}

export interface ProgramHeat {
  number: number
  timeSeconds: number | null
  homeScore: number | null
  awayScore: number | null
  homeTotal: number | null
  awayTotal: number | null
  riders: HeatRider[]
}

export interface MatchProgramEntry extends Match {
  season: number
  divisionId: number
  program: {
    title: string | null
    referees: string[]
    date: string | null
    track: string | null
    bestTime: string | null
    home: ProgramTeam
    away: ProgramTeam
    heats: ProgramHeat[]
  }
}
