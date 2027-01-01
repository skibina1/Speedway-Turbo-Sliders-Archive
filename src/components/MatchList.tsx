import type { DuelMatch } from '../lib/headToHead'
import { programHref } from '../lib/loadPrograms'

interface Props {
  matches: DuelMatch[]
  teamA: string
  teamB: string
}

export function MatchList({ matches, teamA, teamB }: Props) {
  return (
    <section className="panel">
      <h2 id="pojedynki" tabIndex={-1}>Wszystkie pojedynki</h2>
      <div className="table-scroll">
        <table className="data-table match-table">
          <thead>
            <tr>
              <th scope="col">Sezon</th>
              <th scope="col">Liga</th>
              <th scope="col">Kolejka</th>
              <th scope="col">Gospodarz</th>
              <th scope="col">Wynik</th>
              <th scope="col">Gość</th>
              <th scope="col">Zwycięzca</th>
            </tr>
          </thead>
          <tbody>
            {matches.map((match, index) => {
              const href = programHref(match.season, match.matchId)
              const score = `${match.homeScore}:${match.awayScore}`

              return (
                <tr key={`${match.season}-${match.divisionId}-${match.round}-${index}`}>
                  <td>{match.season}</td>
                  <td>{match.divisionId}</td>
                  <td>{match.round}</td>
                  <td>{match.homeTeam}</td>
                  <td className="mono score">
                    {href ? (
                      <a
                        href={href}
                        title="Otwórz program meczu"
                        aria-label={`Wynik ${score}. Otwórz program meczu ${match.homeTeam} – ${match.awayTeam}`}
                      >
                        {score}
                      </a>
                    ) : score}
                  </td>
                  <td>{match.awayTeam}</td>
                  <td
                    className={
                      match.outcome === 'a'
                        ? 'side-a'
                        : match.outcome === 'b'
                          ? 'side-b'
                          : 'side-draw'
                    }
                  >
                    {match.outcome === 'a'
                      ? teamA
                      : match.outcome === 'b'
                        ? teamB
                        : 'remis'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
