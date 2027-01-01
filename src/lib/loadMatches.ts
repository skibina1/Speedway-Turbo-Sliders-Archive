import matchesUrl from '../../data/all-matches.json?url'
import type { MatchesFile, PlayedMatch } from '../types'

export interface Dataset {
  scrapedAt: string
  matches: PlayedMatch[]
  teams: string[]
}

function flatten(file: MatchesFile): PlayedMatch[] {
  const played: PlayedMatch[] = []

  for (const competition of file.competitions) {
    for (const match of competition.matches) {
      if (match.homeScore === null || match.awayScore === null) continue

      played.push({
        season: competition.season,
        divisionId: competition.divisionId,
        round: match.round,
        roundLabel: match.roundLabel,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        detailsUrl: match.detailsUrl,
      })
    }
  }

  // Newest season first, then by round, so "recent form" reads naturally.
  played.sort((a, b) => b.season - a.season || b.round - a.round)
  return played
}

function collectTeams(matches: PlayedMatch[]): string[] {
  const teams = new Set<string>()
  for (const match of matches) {
    teams.add(match.homeTeam)
    teams.add(match.awayTeam)
  }
  return [...teams].sort((a, b) => a.localeCompare(b, 'pl'))
}

export async function loadDataset(signal?: AbortSignal): Promise<Dataset> {
  const response = await fetch(matchesUrl, { signal })
  if (!response.ok) {
    throw new Error(`Nie udało się wczytać danych (HTTP ${response.status})`)
  }

  const file = (await response.json()) as MatchesFile
  const matches = flatten(file)

  return { scrapedAt: file.scrapedAt, matches, teams: collectTeams(matches) }
}
