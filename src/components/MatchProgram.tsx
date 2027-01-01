import { useEffect, useRef, useState } from 'react'
import { loadProgram } from '../lib/loadPrograms'
import type { HelmetColor, MatchProgramEntry, ProgramHeat, ProgramTeam } from '../types'
import './MatchProgram.css'

const missing = '—'
const decimal = new Intl.NumberFormat('pl', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
})
const helmetLabels: Record<HelmetColor, string> = {
  red: 'Czerwony kask',
  blue: 'Niebieski kask',
  white: 'Biały kask',
  yellow: 'Żółty kask',
}

interface LineupProps {
  team: ProgramTeam
  name: string
  starts: number[]
  side: 'home' | 'away'
}

function Lineup({ team, name, starts, side }: LineupProps) {
  const titleId = `program-lineup-${side}`

  return (
    <section className="program-lineup" aria-labelledby={titleId}>
      <h3 id={titleId}>{name}</h3>
      <div className="program-lineup-scroll" role="region" aria-labelledby={titleId} tabIndex={0}>
        <table className="program-table program-lineup-table" aria-labelledby={titleId}>
          <thead>
            <tr>
              <th scope="col">Nr</th>
              <th scope="col">Zawodnik</th>
              {starts.map((start) => (
                <th key={start} scope="col" aria-label={`Start ${start + 1}`}>{start + 1}</th>
              ))}
              <th scope="col">Razem</th>
              <th scope="col">Śr./bieg</th>
            </tr>
          </thead>
          <tbody>
            {team.riders.map((rider, index) => (
              <tr key={index}>
                <td>{rider.number ?? missing}</td>
                <th scope="row">{rider.rider ?? missing}</th>
                {starts.map((start) => <td key={start}>{rider.results[start]}</td>)}
                <td className="program-points">{rider.total ?? missing}</td>
                <td>{rider.averagePerHeat === null ? missing : decimal.format(rider.averagePerHeat)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function HeatCard({ heat }: { heat: ProgramHeat }) {
  const titleId = `program-heat-${heat.number}`

  return (
    <article className="program-heat" aria-labelledby={titleId}>
      <header className="program-heat-heading">
        <h3 id={titleId}>Bieg {heat.number}</h3>
        {heat.timeSeconds !== null && (
          <span className="program-heat-time">{decimal.format(heat.timeSeconds)} s</span>
        )}
      </header>
      <table className="program-table program-heat-table" aria-labelledby={titleId}>
        <thead>
          <tr>
            <th scope="col">Nr</th>
            <th scope="col">Zawodnik</th>
            <th scope="col">Zastępuje</th>
            <th scope="col">Pkt</th>
          </tr>
        </thead>
        <tbody>
          {heat.riders.map((rider, index) => (
            <tr key={index}>
              <td>
                <span
                  className="program-helmet"
                  data-color={rider.helmet}
                  title={rider.helmet && helmetLabels[rider.helmet]}
                >
                  {rider.number ?? missing}
                </span>
              </td>
              <th scope="row">{rider.rider ?? missing}</th>
              <td className="program-substitute">{rider.substitute}</td>
              <td className="program-points">{rider.result ?? missing}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="program-heat-scores">
        <div>
          <dt>Wynik biegu</dt>
          <dd>{heat.homeScore ?? missing} : {heat.awayScore ?? missing}</dd>
        </div>
        <div>
          <dt>Po biegu</dt>
          <dd>{heat.homeTotal ?? missing} : {heat.awayTotal ?? missing}</dd>
        </div>
      </dl>
    </article>
  )
}

function ProgramResults({ match }: { match: MatchProgramEntry }) {
  const { home, away, heats, date, track, referees, bestTime } = match.program
  const homeName = home.name ?? match.homeTeam
  const awayName = away.name ?? match.awayTeam
  const homeScore = match.homeScore ?? home.score
  const awayScore = match.awayScore ?? away.score
  const scoreDiffers = home.score !== null && away.score !== null
    && (home.score !== homeScore || away.score !== awayScore)
  const startCounts = [...home.riders, ...away.riders].map((rider) => rider.results.length)
  const starts = Array.from({ length: Math.max(0, ...startCounts) }, (_, index) => index)
  const split = Math.ceil(heats.length / 2)
  const details = [
    ['Data', date],
    ['Tor', track],
    [referees.length > 1 ? 'Sędziowie' : 'Sędzia', referees.join(', ')],
    ['Najlepszy czas', bestTime],
  ]

  return (
    <>
      <section className="program-match" aria-label="Wynik i informacje o meczu">
        <div className="program-scoreboard">
          <div className="program-side">
            <span>Gospodarze</span>
            <strong>{homeName}</strong>
          </div>
          <p className="program-final-score">
            {homeScore ?? missing}<span>:</span>{awayScore ?? missing}
          </p>
          <div className="program-side">
            <span>Goście</span>
            <strong>{awayName}</strong>
          </div>
        </div>
        {scoreDiffers && (
          <p className="program-recorded-score">Wynik zapisany w programie {home.score} : {away.score}</p>
        )}
        <dl className="program-details">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || missing}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="program-lineups">
        <div className="program-section-heading">
          <h2 id="program-lineups">Składy i punktacja</h2>
          <p>* punkt bonusowy</p>
        </div>
        <div className="program-columns">
          <Lineup team={home} name={homeName} starts={starts} side="home" />
          <Lineup team={away} name={awayName} starts={starts} side="away" />
        </div>
      </section>

      <section aria-labelledby="program-heats">
        <div className="program-section-heading">
          <h2 id="program-heats">Wyniki biegów</h2>
          {heats.length > 0 && <p>Punkty w kolejności gospodarze – goście</p>}
        </div>
        {heats.length ? (
          <div className="program-columns">
            <div className="program-heats">
              {heats.slice(0, split).map((heat) => <HeatCard key={heat.number} heat={heat} />)}
            </div>
            <div className="program-heats">
              {heats.slice(split).map((heat) => <HeatCard key={heat.number} heat={heat} />)}
            </div>
          </div>
        ) : <p className="notice">Brak wyników biegów w archiwum.</p>}
      </section>
    </>
  )
}

type ProgramState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; match: MatchProgramEntry | null }

export function MatchProgram({ season, matchId }: { season: number; matchId: number }) {
  const [state, setState] = useState<ProgramState>({ status: 'loading' })
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    loadProgram(season, matchId, controller.signal)
      .then((match) => {
        if (!controller.signal.aborted) setState({ status: 'loaded', match })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' })
      })

    return () => controller.abort()
  }, [season, matchId])

  const match = state.status === 'loaded' ? state.match : null

  return (
    <main className="app match-program">
      <a className="program-back" href="#pojedynki">
        <span aria-hidden="true">←</span> Wróć do pojedynków
      </a>
      <header className="program-header">
        <h1 ref={heading} tabIndex={-1}>Program meczowy</h1>
        <p>Sezon {season}{match && ` · ${match.program.title ?? match.roundLabel}`}</p>
      </header>

      {state.status === 'loading' && <p className="notice" role="status">Wczytywanie programu…</p>}
      {state.status === 'error' && <p className="notice error" role="alert">Nie udało się wczytać programu meczu.</p>}
      {state.status === 'loaded' && !match && <p className="notice">Brak programu tego meczu w archiwum.</p>}
      {match && <ProgramResults match={match} />}
    </main>
  )
}
