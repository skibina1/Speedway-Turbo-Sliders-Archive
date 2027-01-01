import type { HeadToHead, Outcome } from '../lib/headToHead'

const FORM_LABEL: Record<Outcome, string> = {
  a: 'W',
  b: 'P',
  draw: 'R',
}

function pct(part: number, total: number) {
  return total ? Math.round((part / total) * 100) : 0
}

function formatScore(scoreA: number, scoreB: number) {
  return `${scoreA}:${scoreB}`
}

interface Props {
  stats: HeadToHead
}

export function ComparisonSummary({ stats }: Props) {
  const { a, b, played, draws, teamA, teamB } = stats

  return (
    <section className="summary">
      <header className="scoreline">
        <div className="scoreline-team">
          <span className="team-name">{teamA}</span>
          <strong className="team-wins side-a">{a.wins}</strong>
        </div>
        <div className="scoreline-middle">
          <span className="draws">{draws}</span>
          <span className="draws-label">remisy</span>
          <span className="played">{played} pojedynków</span>
        </div>
        <div className="scoreline-team">
          <strong className="team-wins side-b">{b.wins}</strong>
          <span className="team-name">{teamB}</span>
        </div>
      </header>

      <div
        className="win-bar"
        role="img"
        aria-label={`${teamA} ${a.wins} zwycięstw, ${draws} remisów, ${teamB} ${b.wins} zwycięstw`}
      >
        <span className="bar-a" style={{ width: `${pct(a.wins, played)}%` }} />
        <span className="bar-draw" style={{ width: `${pct(draws, played)}%` }} />
        <span className="bar-b" style={{ width: `${pct(b.wins, played)}%` }} />
      </div>

      <dl className="stat-grid">
        <StatRow
          label="Skuteczność"
          valueA={`${pct(a.wins, played)}%`}
          valueB={`${pct(b.wins, played)}%`}
          compare={[a.wins, b.wins]}
        />
        <StatRow
          label="Zdobyte punkty"
          valueA={a.pointsFor}
          valueB={b.pointsFor}
          compare={[a.pointsFor, b.pointsFor]}
        />
        <StatRow
          label="Średnia punktów"
          valueA={a.avgPointsFor.toFixed(1)}
          valueB={b.avgPointsFor.toFixed(1)}
          compare={[a.avgPointsFor, b.avgPointsFor]}
        />
        <StatRow
          label="Bilans punktowy"
          valueA={signed(a.pointsFor - a.pointsAgainst)}
          valueB={signed(b.pointsFor - b.pointsAgainst)}
          compare={[
            a.pointsFor - a.pointsAgainst,
            b.pointsFor - b.pointsAgainst,
          ]}
        />
        <StatRow
          label="Wygrane u siebie"
          valueA={a.winsAtHome}
          valueB={b.winsAtHome}
          compare={[a.winsAtHome, b.winsAtHome]}
        />
        <StatRow
          label="Wygrane na wyjeździe"
          valueA={a.winsAway}
          valueB={b.winsAway}
          compare={[a.winsAway, b.winsAway]}
        />
        <StatRow
          label="Najdłuższa seria zwycięstw"
          valueA={a.longestWinStreak}
          valueB={b.longestWinStreak}
          compare={[a.longestWinStreak, b.longestWinStreak]}
        />
        <StatRow
          label="Najwyższe zwycięstwo"
          valueA={
            a.biggestWin
              ? `${formatScore(a.biggestWin.scoreA, a.biggestWin.scoreB)} (S${a.biggestWin.season})`
              : '—'
          }
          valueB={
            b.biggestWin
              ? `${formatScore(b.biggestWin.scoreB, b.biggestWin.scoreA)} (S${b.biggestWin.season})`
              : '—'
          }
        />
      </dl>

      {stats.recentForm.length > 0 && (
        <p className="form">
          <span className="form-label">Ostatnie pojedynki (od najnowszego):</span>
          {stats.recentForm.map((outcome, index) => (
            <span key={index} className={`form-chip form-${outcome}`}>
              {FORM_LABEL[outcome]}
            </span>
          ))}
          <span className="form-hint">
            W / R / P z perspektywy zespołu {teamA}
          </span>
        </p>
      )}
    </section>
  )
}

function signed(value: number) {
  return value > 0 ? `+${value}` : String(value)
}

interface StatRowProps {
  label: string
  valueA: string | number
  valueB: string | number
  compare?: [number, number]
}

function StatRow({ label, valueA, valueB, compare }: StatRowProps) {
  const better = !compare || compare[0] === compare[1]
    ? null
    : compare[0] > compare[1]
      ? 'a'
      : 'b'

  return (
    <div className="stat-row">
      <dd className={`stat-value ${better === 'a' ? 'is-better' : ''}`}>
        {valueA}
      </dd>
      <dt className="stat-label">{label}</dt>
      <dd className={`stat-value ${better === 'b' ? 'is-better' : ''}`}>
        {valueB}
      </dd>
    </div>
  )
}
