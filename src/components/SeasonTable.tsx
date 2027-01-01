import type { SeasonSummary } from '../lib/headToHead'

interface Props {
  seasons: SeasonSummary[]
  teamA: string
  teamB: string
}

export function SeasonTable({ seasons, teamA, teamB }: Props) {
  return (
    <section className="panel">
      <h2>Sezon po sezonie</h2>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Sezon</th>
              <th scope="col">Mecze</th>
              <th scope="col">{teamA}</th>
              <th scope="col">Remisy</th>
              <th scope="col">{teamB}</th>
              <th scope="col">Punkty</th>
            </tr>
          </thead>
          <tbody>
            {seasons.map((season) => (
              <tr key={season.season}>
                <th scope="row">{season.season}</th>
                <td>{season.played}</td>
                <td className="side-a">{season.winsA}</td>
                <td>{season.draws}</td>
                <td className="side-b">{season.winsB}</td>
                <td className="mono">
                  {season.pointsA}:{season.pointsB}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
