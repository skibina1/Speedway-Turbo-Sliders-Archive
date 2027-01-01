import { useId, useMemo, useState } from 'react'

interface TeamPickerProps {
  label: string
  teams: string[]
  value: string
  disabledTeam?: string
  onChange: (team: string) => void
}

export function TeamPicker({
  label,
  teams,
  value,
  disabledTeam,
  onChange,
}: TeamPickerProps) {
  const id = useId()
  const [query, setQuery] = useState('')

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return teams
    return teams.filter((team) => team.toLowerCase().includes(needle))
  }, [teams, query])

  return (
    <div className="team-picker">
      <label htmlFor={id}>{label}</label>
      <input
        type="search"
        className="team-filter"
        placeholder="Filtruj zespoły…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={`Filtruj: ${label}`}
      />
      <select
        id={id}
        className="team-select"
        value={value}
        size={10}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="" disabled>
          {visible.length === 0 ? 'Brak wyników' : '— wybierz zespół —'}
        </option>
        {visible.map((team) => (
          <option key={team} value={team} disabled={team === disabledTeam}>
            {team}
          </option>
        ))}
      </select>
    </div>
  )
}
