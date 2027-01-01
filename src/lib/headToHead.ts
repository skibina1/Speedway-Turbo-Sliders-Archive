import type { PlayedMatch } from '../types'

export type Outcome = 'a' | 'b' | 'draw'

export interface DuelMatch extends PlayedMatch {
  /** Score of the first selected team, regardless of home/away. */
  scoreA: number
  scoreB: number
  aWasHome: boolean
  outcome: Outcome
}

export interface SideStats {
  team: string
  wins: number
  winsAtHome: number
  winsAway: number
  pointsFor: number
  pointsAgainst: number
  avgPointsFor: number
  biggestWin: DuelMatch | null
  longestWinStreak: number
}

export interface SeasonSummary {
  season: number
  played: number
  winsA: number
  draws: number
  winsB: number
  pointsA: number
  pointsB: number
}

export interface HeadToHead {
  teamA: string
  teamB: string
  matches: DuelMatch[]
  played: number
  draws: number
  a: SideStats
  b: SideStats
  seasons: SeasonSummary[]
  /** Outcomes of the five most recent duels, newest first. */
  recentForm: Outcome[]
}

function toDuel(match: PlayedMatch, teamA: string): DuelMatch {
  const aWasHome = match.homeTeam === teamA
  const scoreA = aWasHome ? match.homeScore : match.awayScore
  const scoreB = aWasHome ? match.awayScore : match.homeScore

  return {
    ...match,
    scoreA,
    scoreB,
    aWasHome,
    outcome: scoreA === scoreB ? 'draw' : scoreA > scoreB ? 'a' : 'b',
  }
}

function buildSide(
  team: string,
  duels: DuelMatch[],
  side: 'a' | 'b',
): SideStats {
  const stats: SideStats = {
    team,
    wins: 0,
    winsAtHome: 0,
    winsAway: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    avgPointsFor: 0,
    biggestWin: null,
    longestWinStreak: 0,
  }

  let streak = 0
  let bestMargin = 0

  // `duels` is newest-first; walk backwards so streaks follow the timeline.
  for (let i = duels.length - 1; i >= 0; i--) {
    const duel = duels[i]
    const isHome = side === 'a' ? duel.aWasHome : !duel.aWasHome
    const scoreFor = side === 'a' ? duel.scoreA : duel.scoreB
    const scoreAgainst = side === 'a' ? duel.scoreB : duel.scoreA

    stats.pointsFor += scoreFor
    stats.pointsAgainst += scoreAgainst

    if (duel.outcome === side) {
      stats.wins++
      if (isHome) stats.winsAtHome++
      else stats.winsAway++

      streak++
      stats.longestWinStreak = Math.max(stats.longestWinStreak, streak)

      const margin = scoreFor - scoreAgainst
      if (margin > bestMargin) {
        bestMargin = margin
        stats.biggestWin = duel
      }
    } else {
      streak = 0
    }
  }

  stats.avgPointsFor = duels.length ? stats.pointsFor / duels.length : 0
  return stats
}

function buildSeasons(duels: DuelMatch[]): SeasonSummary[] {
  const bySeason = new Map<number, SeasonSummary>()

  for (const duel of duels) {
    let summary = bySeason.get(duel.season)
    if (!summary) {
      summary = {
        season: duel.season,
        played: 0,
        winsA: 0,
        draws: 0,
        winsB: 0,
        pointsA: 0,
        pointsB: 0,
      }
      bySeason.set(duel.season, summary)
    }

    summary.played++
    summary.pointsA += duel.scoreA
    summary.pointsB += duel.scoreB
    if (duel.outcome === 'a') summary.winsA++
    else if (duel.outcome === 'b') summary.winsB++
    else summary.draws++
  }

  return [...bySeason.values()].sort((x, y) => y.season - x.season)
}

export function headToHead(
  matches: PlayedMatch[],
  teamA: string,
  teamB: string,
): HeadToHead {
  const duels = matches
    .filter(
      (match) =>
        (match.homeTeam === teamA && match.awayTeam === teamB) ||
        (match.homeTeam === teamB && match.awayTeam === teamA),
    )
    .map((match) => toDuel(match, teamA))

  return {
    teamA,
    teamB,
    matches: duels,
    played: duels.length,
    draws: duels.filter((duel) => duel.outcome === 'draw').length,
    a: buildSide(teamA, duels, 'a'),
    b: buildSide(teamB, duels, 'b'),
    seasons: buildSeasons(duels),
    recentForm: duels.slice(0, 5).map((duel) => duel.outcome),
  }
}

/** Teams that have ever faced the given team — used to narrow the second picker. */
export function opponentsOf(
  matches: PlayedMatch[],
  team: string,
): Set<string> {
  const opponents = new Set<string>()
  for (const match of matches) {
    if (match.homeTeam === team) opponents.add(match.awayTeam)
    else if (match.awayTeam === team) opponents.add(match.homeTeam)
  }
  return opponents
}
