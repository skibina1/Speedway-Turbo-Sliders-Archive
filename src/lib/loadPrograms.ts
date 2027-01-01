import type { MatchProgramEntry } from '../types'

interface ProgramsFile {
  programs: MatchProgramEntry[]
}

const seasonFiles = import.meta.glob<string>('../../data/programs/programs-season-*.json', {
  eager: true,
  import: 'default',
  query: '?url',
})

let cachedSeason: { season: number; file: ProgramsFile } | undefined

function seasonFile(season: number) {
  return seasonFiles[`../../data/programs/programs-season-${season}.json`]
}

export function programHref(season: number, matchId: number | null) {
  return matchId != null && seasonFile(season) ? `#/program/${season}/${matchId}` : null
}

export async function loadProgram(season: number, matchId: number, signal: AbortSignal) {
  const url = seasonFile(season)
  if (!url) return null

  if (cachedSeason?.season !== season) {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const file = (await response.json()) as ProgramsFile
    signal.throwIfAborted()
    cachedSeason = { season, file }
  }

  return cachedSeason.file.programs.find((match) => match.matchId === matchId) ?? null
}
