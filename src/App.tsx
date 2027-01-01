import { useEffect, useMemo, useState } from 'react'
import { ComparisonSummary } from './components/ComparisonSummary'
import { MatchList } from './components/MatchList'
import { MatchProgram } from './components/MatchProgram'
import { SeasonTable } from './components/SeasonTable'
import { TeamPicker } from './components/TeamPicker'
import { headToHead, opponentsOf } from './lib/headToHead'
import { loadDataset, type Dataset } from './lib/loadMatches'
import './App.css'

function TeamComparison({ active }: { active: boolean }) {
  const [dataset, setDataset] = useState<Dataset | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [teamA, setTeamA] = useState('')
  const [teamB, setTeamB] = useState('')
  const [onlyOpponents, setOnlyOpponents] = useState(true)

  useEffect(() => {
    if (!active || dataset || error) return

    const controller = new AbortController()

    loadDataset(controller.signal)
      .then(setDataset)
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : String(cause))
      })

    return () => controller.abort()
  }, [active, dataset, error])

  const teamsB = useMemo(() => {
    if (!dataset) return []
    if (!onlyOpponents || !teamA) return dataset.teams
    const opponents = opponentsOf(dataset.matches, teamA)
    return dataset.teams.filter((team) => opponents.has(team))
  }, [dataset, teamA, onlyOpponents])

  const stats = useMemo(() => {
    if (!dataset || !teamA || !teamB || teamA === teamB) return null
    return headToHead(dataset.matches, teamA, teamB)
  }, [dataset, teamA, teamB])

  if (error) {
    return (
      <main className="app">
        <h1>Historia pojedynków</h1>
        <p className="notice error">{error}</p>
      </main>
    )
  }

  if (!dataset) {
    return (
      <main className="app">
        <h1>Historia pojedynków</h1>
        <p className="notice">Wczytywanie wyników…</p>
      </main>
    )
  }

  return (
    <main className="app">
      <header className="app-header">
        <h1>Historia pojedynków</h1>
        <p className="subtitle">
          {dataset.matches.length.toLocaleString('pl')} rozegranych meczów ·{' '}
          {dataset.teams.length} zespołów
        </p>
      </header>

      <section className="pickers">
        <TeamPicker
          label="Zespół 1"
          teams={dataset.teams}
          value={teamA}
          disabledTeam={teamB}
          onChange={setTeamA}
        />

        <div className="pickers-middle">
          <span className="versus">vs</span>
          <button
            type="button"
            className="swap"
            disabled={!teamA || !teamB}
            onClick={() => {
              setTeamA(teamB)
              setTeamB(teamA)
            }}
          >
            Zamień
          </button>
          <label className="toggle">
            <input
              type="checkbox"
              checked={onlyOpponents}
              onChange={(event) => setOnlyOpponents(event.target.checked)}
            />
            Tylko rywale zespołu 1
          </label>
        </div>

        <TeamPicker
          label="Zespół 2"
          teams={teamsB}
          value={teamB}
          disabledTeam={teamA}
          onChange={setTeamB}
        />
      </section>

      {!stats && (
        <p className="notice">
          Wybierz dwa różne zespoły, aby zobaczyć statystyki ich pojedynków.
        </p>
      )}

      {stats && stats.played === 0 && (
        <p className="notice">
          {stats.teamA} i {stats.teamB} nigdy ze sobą nie grały.
        </p>
      )}

      {stats && stats.played > 0 && (
        <>
          <ComparisonSummary stats={stats} />
          <SeasonTable
            seasons={stats.seasons}
            teamA={stats.teamA}
            teamB={stats.teamB}
          />
          <MatchList
            matches={stats.matches}
            teamA={stats.teamA}
            teamB={stats.teamB}
          />
        </>
      )}
    </main>
  )
}

function App() {
  const [hash, setHash] = useState(() => window.location.hash)
  const programPath = /^#\/program\/(\d+)\/(\d+)$/.exec(hash)

  useEffect(() => {
    const updateHash = () => setHash(window.location.hash)
    window.addEventListener('hashchange', updateHash)
    return () => window.removeEventListener('hashchange', updateHash)
  }, [])

  useEffect(() => {
    if (hash !== '#pojedynki') return
    const matchList = document.getElementById('pojedynki')
    if (matchList) matchList.focus()
    else window.scrollTo(0, 0)
  }, [hash])

  return (
    <>
      <div hidden={programPath !== null}>
        <TeamComparison active={programPath === null} />
      </div>
      {programPath && (
        <MatchProgram key={hash} season={Number(programPath[1])} matchId={Number(programPath[2])} />
      )}
    </>
  )
}

export default App
