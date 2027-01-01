# Speedway Turbo Sliders Archive

An archive and analysis project for Speedway Turbo Sliders competitions hosted on
[sts-pl.eu](https://sts-pl.eu). The current data snapshot includes schedules, standings, and 7,508
matches from 240 competitions across seasons 0–37; 15,165 rider-stat records; medal data for 17
tournaments; and 5,734 race programs from seasons 10–37. A React + TypeScript app compares teams'
head-to-head histories, and scrapers refresh competition, rider-stat, and race-program data.

## Requirements

- Node.js **22.18+** (the scraper uses native `.ts` execution and `fetch`)
- pnpm

```bash
pnpm install
pnpm dev
```

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | start the Vite development server |
| `pnpm build` | type-check (`tsc -b`) and create a production build |
| `pnpm preview` | preview the production build |
| `pnpm lint` | run ESLint |
| `pnpm scrape` | scrape one season and division to JSON |
| `pnpm scrape:all` | scrape **all** seasons and divisions to JSON |
| `pnpm scrape:stats` | scrape rider statistics for competitions in `data/all-matches.json` |
| `pnpm scrape:programs` | scrape race programs from `detailsUrl` links |
| `pnpm download:replays` | download heat replays from the archived race programs |

---

## App: head-to-head history

Choose two teams to compare their head-to-head statistics based on
[data/all-matches.json](data/all-matches.json).

### Features

- two team pickers with text filtering and a **Swap** button
- the second team's list is limited to the first team's actual opponents by default (this can be disabled)
- wins and draws summary with a proportional bar
- comparison of win rate, points scored, average points per match, heat points difference,
  home and away wins, longest winning streak, and biggest win
- form from the five most recent head-to-head matches (W = win, R = draw, P = loss; labels are in Polish)
- season-by-season table
- full match list with links to details on the source site

### Code structure

| File | Purpose |
| --- | --- |
| [src/types.ts](src/types.ts) | input data types and flattened `PlayedMatch` type |
| [src/lib/loadMatches.ts](src/lib/loadMatches.ts) | load and flatten JSON, then collect teams |
| [src/lib/headToHead.ts](src/lib/headToHead.ts) | calculate head-to-head statistics (`headToHead`, `opponentsOf`) |
| [src/components/TeamPicker.tsx](src/components/TeamPicker.tsx) | filtered team picker |
| [src/components/ComparisonSummary.tsx](src/components/ComparisonSummary.tsx) | statistics summary and comparison |
| [src/components/SeasonTable.tsx](src/components/SeasonTable.tsx) | season-by-season summary |
| [src/components/MatchList.tsx](src/components/MatchList.tsx) | list of all head-to-head matches |
| [src/App.tsx](src/App.tsx) | team selection state and view composition |

Data is loaded with `import matchesUrl from '../../data/all-matches.json?url'` and `fetch`,
so Vite emits the JSON as a separate file instead of bundling about 2 MB into the JavaScript.
Only matches with complete scores are included.

### Refresh the data

```bash
pnpm scrape:all   # overwrites data/all-matches.json
```

---

## Results scraper

Data source: `https://sts-pl.eu/ajax.php?mode=table_history&season=<season>&division_id=<division_id>`

The endpoint returns an HTML fragment containing the standings table and match schedule with results.
The scraper parses it without additional dependencies and saves structured JSON.

Source: [scripts/scrape-matches.ts](scripts/scrape-matches.ts)

### Usage

```bash
# defaults: season=34, division=1, out=data/matches.json
pnpm scrape

# another season, division, or output file
pnpm scrape --season 33 --division 2 --out data/sezon-33-dyw-2.json

# all divisions in one season, saved to one file
pnpm scrape --season 34 --all-divisions --out data/sezon-34-dywizje.json
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `--season` | `34` | season number (the `season` URL parameter) |
| `--division` | `1` | division ID (the `division_id` URL parameter) |
| `--all-divisions` | off | scrape divisions `1..30` for the season specified by `--season` |
| `--out` | `data/matches.json` | output file path (directories are created automatically) |

In `--all-divisions` mode, the output is an aggregate object with `seasonRange`, `divisionRange`,
`totals`, `competitions`, and `errors` fields. By default, it is saved to
`data/sezon-<number>-dywizje.json`.

When it finishes, the scraper prints a summary, for example:

```
Saved 56 matches (56 with results) and 8 standings rows to /.../data/matches.json
```

### Output format

```jsonc
{
  "source": "https://sts-pl.eu/ajax.php?mode=table_history&season=34&division_id=1",
  "scrapedAt": "2026-07-31T14:01:29.294Z",
  "season": 34,
  "divisionId": 1,
  "standings": [
    {
      "position": 1,
      "team": "Biting Lizards",
      "matches": 14,   // matches ridden (M)
      "points": 28,    // league table points (Pts)
      "bonus": 6,      // bonus points (Bon.)
      "wins": 11,      // W
      "draws": 0,      // D
      "losses": 3,     // L
      "balance": 176   // heat points difference
    }
  ],
  "matches": [
    {
      "round": 1,
      "roundLabel": "1. KOLEJKA",
      "homeTeam": "Biting Lizards",
      "awayTeam": "Włókniarz Forum Team II",
      "homeScore": 67,
      "awayScore": 23,
      "matchId": 6079,
      "detailsUrl": "https://sts-pl.eu/stsprog/lo?id=6079"
    }
  ]
}
```

Matches that have not yet been ridden have `homeScore`, `awayScore`, `matchId`, and `detailsUrl` set to `null`,
so the scraper also works with ongoing seasons.

### Programmatic usage

The scraper exports functions and types, so you can call it from another script:

```ts
import { scrape, parseMatches } from './scripts/scrape-matches.ts'

const result = await scrape(34, 1)
console.log(result.matches.length)
```

Exported types: `Match`, `StandingsRow`, `ScrapeResult`.

### Troubleshooting

**`TypeError: fetch failed` / `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` / `SELF_SIGNED_CERT_IN_CHAIN`**

This error means Node.js could not verify the TLS certificate chain.
The `pnpm scrape`, `pnpm scrape:all`, `pnpm scrape:stats`, and `pnpm scrape:programs` commands use
`--use-system-ca` to add certificates from the system store, including the Windows certificate store,
to Node.js's built-in list of trusted CAs. If your network uses a corporate TLS proxy and the error
continues, set `NODE_EXTRA_CA_CERTS` to the path of a trusted corporate CA certificate in PEM format.

In PowerShell:

```powershell
$env:NODE_EXTRA_CA_CERTS = 'C:\certificates\company-ca.pem'
pnpm scrape
```

In Bash:

```bash
NODE_EXTRA_CA_CERTS=/path/to/company-ca.crt pnpm scrape
```

> Do not use `NODE_TLS_REJECT_UNAUTHORIZED=0`: it disables certificate verification and exposes the connection to MITM attacks.

**Empty `matches` / `standings`**

This usually means the site's HTML structure changed or the `season` / `division` combination does not exist.
Check the raw endpoint response:

```bash
curl -s "https://sts-pl.eu/ajax.php?mode=table_history&season=34&division_id=1" | head -50
```

---

## Scrape all seasons and divisions

```bash
pnpm scrape:all
```

The scraper checks seasons `0..36` and divisions `1..30`, skipping combinations for which the endpoint
returns neither standings nor a schedule. It also saves competitions whose matches do not have results yet.
By default, the output is written to `data/all-matches.json`.

### Options

| Option | Default | Description |
| --- | --- | --- |
| `--out` | `data/all-matches.json` | output file path |
| `--max-season` | `36` | highest season number to check |
| `--max-division` | `30` | highest division ID to check |
| `--delay` | `300` | delay between requests in milliseconds |
| `--canary-every` | `25` | check the server health after this many requests |
| `--cooldown` | `60000` | pause length after degraded responses are detected (ms) |

### Output format

```jsonc
{
  "scrapedAt": "2026-08-05T09:12:00.000Z",
  "seasonRange": [0, 36],
  "divisionRange": [1, 30],
  "totals": { "competitions": 210, "matches": 6500, "matchesWithResults": 6480 },
  "competitions": [
    {
      "season": 1,
      "divisionId": 1,
      "url": "https://sts-pl.eu/ajax.php?mode=table_history&season=1&division_id=1",
      "standings": [ /* as above */ ],
      "matches": [ /* as above */ ]
    }
  ],
  "errors": [] // combinations that could not be fetched after retries
}
```

### Why scraping takes a while

The endpoint is unstable and needs to be queried carefully:

- **It does not handle parallel requests well.** Multiple simultaneous connections can cause `500` responses
  or, more seriously, `200` responses with empty bodies. Requests are therefore sent sequentially with the
  `--delay` interval.
- **An empty `200` response looks like “no data.”** The server periodically stops serving archived seasons.
  Every `--canary-every` requests, the scraper refreshes a *canary*: the oldest combination that has already
  returned data. If the canary response is empty, the scraper waits for `--cooldown` and retries all suspect
  combinations from the latest window instead of treating them as empty.

This prevents archived seasons from silently disappearing from the results. Increasing `--delay` and
decreasing `--canary-every` can produce more complete data at the cost of extra time.

---

## Rider statistics scraper

```bash
pnpm scrape:stats
```

The [scrape-stats.ts](scripts/scrape-stats.ts) script fetches `stats_history` statistics for each unique
`season` and `divisionId` pair in `competitions` from `data/all-matches.json`. It also includes entries
that only have standings. The script fetches tables sequentially with a default three-second delay.
If the server starts returning empty tables, the script checks a table that previously returned data.
If that table is empty too, it waits and retries after archive access is restored.

The output is written to `data/all-stats.json`. Each `competitions` entry contains a season, division,
source URL, and `players` rows with rider data, points, bonuses, and averages. Empty numeric cells have
the value `null`. An empty table produces `players: []`, and failed requests are recorded in `errors`.

The `--delay` option changes the interval between requests in milliseconds. The `--input` and `--out`
options change the competitions input file and output file, respectively.

---

## Race programs scraper

The script fetches race programs from `detailsUrl` links in `data/all-matches.json`, starting with season 10.
It supports `/lo?id=ID` and `/stsprog/lo?id=ID` links. Matches without a program URL are skipped.
By default, output files are saved in `data/programs/`.

| Scope | Command | Default JSON output |
| --- | --- | --- |
| All seasons from 10 onward | `pnpm scrape:programs --all` | `data/programs/programs-season-<number>.json` (one file per season) |
| All divisions in season 10 | `pnpm scrape:programs --season 10` | `data/programs/programs-season-10.json` |
| Division 1 in season 10 | `pnpm scrape:programs --season 10 --division 1` | `data/programs/programs-season-10-division-1.json` |
| Match with `matchId` 331 | `pnpm scrape:programs --match 331` | `data/programs/program-331.json` |

Each item in `programs` contains match data from the results list and the parsed `program`, including
competition metadata, team lineups and scores, heats, times, and available replay URLs. Scoring symbols
such as `2*` and `w` are preserved. Empty cells have the value `null`. The match-level `homeScore` and
`awayScore` values come from the results list. `program.home.score` and `program.away.score` come from
the program tables.

The scraper fetches pages sequentially with a 500 ms delay. The `--delay` option changes the interval
in milliseconds, and `--input` and `--out` set the input and output file paths. With `--all`, `--out`
accepts a `{season}` placeholder; without one, `-season-<number>` is added before the file extension.
Failed requests or parsing errors are added to `errors`, and the script then exits with code 1. Running
the command without options displays the help message.

---

## Download heat replays

```bash
# Download replays for one season
pnpm download:replays --season 18

# Download replays for one match
pnpm download:replays --season 18 --match 3119

# Download replays for all seasons
pnpm download:replays
```

The script reads `replayUrl` links from `data/programs/` and writes one `replays.tar.gz` per match to
`data/replays/season-<season>/match-<matchId>-<homeTeam>_vs_<awayTeam>/`. The archive contains replay
files named by heat, such as `heat-01.tsr`. The script unpacks gzip downloads from STS before adding
their contents to the archive. Run `tar -xzf replays.tar.gz` in the match folder to extract the files.

The script uses the system `tar` command. Run the same download command again to resume. The script
reuses archived heats, downloads saved during an interrupted run, and previously downloaded files
in both match folder formats. It records failed downloads in `data/replays/download-report.json`.

The script waits 500 ms between requests by default. Use `--delay` to change the wait in milliseconds
and `--out` to choose another output directory. If the server responds with HTTP 429, the script
writes the report and stops so you can resume after the rate limit resets.

---

## Extending the ESLint configuration

For a production app, consider enabling type-aware rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x)
and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom)
to add React-specific rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
