# program_zuzlowy

Aplikacja React + TypeScript (Vite) do porównywania historii pojedynków między zespołami
żużlowymi, wraz ze scraperem wyników z serwisu [sts-pl.eu](https://sts-pl.eu).

## Wymagania

- Node.js **22.18+** (skrypt korzysta z natywnego wykonywania plików `.ts` oraz `fetch`)
- pnpm

```bash
pnpm install
pnpm dev
```

## Skrypty

| Komenda | Opis |
| --- | --- |
| `pnpm dev` | serwer deweloperski Vite |
| `pnpm build` | type-check (`tsc -b`) + build produkcyjny |
| `pnpm preview` | podgląd zbudowanej aplikacji |
| `pnpm lint` | ESLint |
| `pnpm scrape` | pobranie jednego sezonu/dywizji do JSON |
| `pnpm scrape:all` | pobranie **wszystkich** sezonów i dywizji do JSON |
| `pnpm scrape:stats` | pobranie statystyk zawodników dla rozgrywek z `data/all-matches.json` |
| `pnpm scrape:programs` | pobranie programów zawodów z adresów `detailsUrl` |

---

## Aplikacja — historia pojedynków

Użytkownik wybiera dwa zespoły, a aplikacja liczy statystyki ich bezpośrednich spotkań
na podstawie [data/all-matches.json](data/all-matches.json).

### Funkcje

- dwie listy zespołów z filtrem tekstowym i przyciskiem **Zamień**
- lista drugiego zespołu domyślnie zawężona do faktycznych rywali pierwszego (można wyłączyć)
- bilans zwycięstw / remisów wraz z paskiem proporcji
- porównanie: skuteczność, zdobyte punkty, średnia punktów na mecz, bilans małych punktów,
  wygrane u siebie i na wyjeździe, najdłuższa seria zwycięstw, najwyższe zwycięstwo
- forma z pięciu ostatnich pojedynków (W / R / P)
- tabela sezon po sezonie
- pełna lista meczów z linkami do szczegółów w serwisie źródłowym

### Struktura kodu

| Plik | Rola |
| --- | --- |
| [src/types.ts](src/types.ts) | typy danych wejściowych oraz spłaszczony `PlayedMatch` |
| [src/lib/loadMatches.ts](src/lib/loadMatches.ts) | wczytanie i spłaszczenie JSON-a, lista zespołów |
| [src/lib/headToHead.ts](src/lib/headToHead.ts) | obliczanie statystyk pojedynków (`headToHead`, `opponentsOf`) |
| [src/components/TeamPicker.tsx](src/components/TeamPicker.tsx) | wybór zespołu z filtrowaniem |
| [src/components/ComparisonSummary.tsx](src/components/ComparisonSummary.tsx) | podsumowanie i porównanie statystyk |
| [src/components/SeasonTable.tsx](src/components/SeasonTable.tsx) | zestawienie sezon po sezonie |
| [src/components/MatchList.tsx](src/components/MatchList.tsx) | lista wszystkich pojedynków |
| [src/App.tsx](src/App.tsx) | stan wyboru zespołów i złożenie widoku |

Dane ładowane są przez `import matchesUrl from '../../data/all-matches.json?url'` i `fetch`,
przez co Vite emituje JSON jako osobny plik zamiast wciągać ~2 MB do bundla JS.
Uwzględniane są wyłącznie mecze z kompletnym wynikiem.

### Odświeżenie danych

```bash
pnpm scrape:all   # nadpisuje data/all-matches.json
```

---

## Scraper wyników

Źródło danych: `https://sts-pl.eu/ajax.php?mode=table_history&season=<season>&division_id=<division_id>`

Endpoint zwraca fragment HTML zawierający tabelę ligową oraz terminarz z wynikami.
Scraper parsuje go bez dodatkowych zależności i zapisuje ustrukturyzowany JSON.

Kod: [scripts/scrape-matches.ts](scripts/scrape-matches.ts)

### Użycie

```bash
# domyślnie: season=34, division=1, out=data/matches.json
pnpm scrape

# inny sezon / dywizja / plik wyjściowy
pnpm scrape --season 33 --division 2 --out data/sezon-33-dyw-2.json

# wszystkie dywizje jednego sezonu, zebrane w jednym pliku
pnpm scrape --season 34 --all-divisions --out data/sezon-34-dywizje.json
```

### Parametry

| Flaga | Domyślnie | Opis |
| --- | --- | --- |
| `--season` | `34` | numer sezonu (parametr `season` w URL) |
| `--division` | `1` | identyfikator dywizji (parametr `division_id` w URL) |
| `--all-divisions` | wyłączona | pobiera dywizje `1..30` dla sezonu podanego przez `--season` |
| `--out` | `data/matches.json` | ścieżka pliku wyjściowego (katalogi tworzone automatycznie) |

W trybie `--all-divisions` wynik ma format zbiorczy z polami `seasonRange`, `divisionRange`,
`totals`, `competitions` i `errors`. Domyślnie zapisuje się do
`data/sezon-<numer>-dywizje.json`.

Po zakończeniu skrypt wypisuje podsumowanie, np.:

```
Saved 56 matches (56 with results) and 8 standings rows to /.../data/matches.json
```

### Format wyjściowy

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
      "matches": 14,   // rozegrane mecze (M)
      "points": 28,    // punkty w tabeli (Pkt)
      "bonus": 6,      // punkty bonusowe (Bon.)
      "wins": 11,      // Z
      "draws": 0,      // R
      "losses": 3,     // P
      "balance": 176   // bilans małych punktów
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

Mecze jeszcze nierozegrane mają `homeScore`, `awayScore`, `matchId` i `detailsUrl` równe `null`,
dzięki czemu scraper działa również dla trwających sezonów.

### Użycie programistyczne

Scraper eksportuje funkcje i typy, więc można go wywołać z innego skryptu:

```ts
import { scrape, parseMatches } from './scripts/scrape-matches.ts'

const result = await scrape(34, 1)
console.log(result.matches.length)
```

Eksportowane typy: `Match`, `StandingsRow`, `ScrapeResult`.

### Rozwiązywanie problemów

**`TypeError: fetch failed` / `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` / `SELF_SIGNED_CERT_IN_CHAIN`**

Błąd oznacza, że Node.js nie mógł zweryfikować łańcucha certyfikatów TLS.
Polecenia `pnpm scrape`, `pnpm scrape:all`, `pnpm scrape:stats` i `pnpm scrape:programs` używają flagi `--use-system-ca`, która
uzupełnia wbudowaną listę zaufanych CA o certyfikaty z systemu, w tym z magazynu Windows.
Jeśli Twoja sieć korzysta z firmowego proxy TLS i błąd nadal występuje, ustaw
`NODE_EXTRA_CA_CERTS` na ścieżkę do zaufanego certyfikatu firmowego CA w formacie PEM.

W PowerShellu:

```powershell
$env:NODE_EXTRA_CA_CERTS = 'C:\certyfikaty\firmowe-ca.pem'
pnpm scrape
```

W Bashu:

```bash
NODE_EXTRA_CA_CERTS=/sciezka/do/firmowe-ca.crt pnpm scrape
```

> Nie używaj `NODE_TLS_REJECT_UNAUTHORIZED=0` — wyłącza weryfikację certyfikatów i naraża połączenie na atak MITM.

**Puste `matches` / `standings`**

Oznacza najczęściej zmianę struktury HTML po stronie serwisu albo nieistniejącą kombinację
`season` / `division`. Sprawdź surową odpowiedź endpointu:

```bash
curl -s "https://sts-pl.eu/ajax.php?mode=table_history&season=34&division_id=1" | head -50
```

---

## Pobranie wszystkich sezonów i dywizji

```bash
pnpm scrape:all
```

Przechodzi po sezonach `0..36` i dywizjach `1..30`, pomijając kombinacje, dla których endpoint
nie zwraca tabeli ani terminarza. Zapisuje też rozgrywki, w których mecze nie mają jeszcze wyników.
Wynik trafia domyślnie do `data/all-matches.json`.

### Parametry

| Flaga | Domyślnie | Opis |
| --- | --- | --- |
| `--out` | `data/all-matches.json` | ścieżka pliku wyjściowego |
| `--max-season` | `36` | najwyższy sprawdzany numer sezonu |
| `--max-division` | `30` | najwyższy sprawdzany identyfikator dywizji |
| `--delay` | `300` | odstęp między żądaniami w ms |
| `--canary-every` | `25` | co ile żądań sprawdzać kondycję serwera |
| `--cooldown` | `60000` | długość przerwy po wykryciu degradacji (ms) |

### Format wyjściowy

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
      "standings": [ /* jak wyżej */ ],
      "matches": [ /* jak wyżej */ ]
    }
  ],
  "errors": [] // kombinacje, których nie udało się pobrać mimo ponowień
}
```

### Dlaczego pobieranie trwa długo

Endpoint jest niestabilny i wymaga ostrożnego traktowania:

- **Nie znosi równoległych żądań** — przy kilku połączeniach naraz odpowiada `500` albo, co groźniejsze,
  zwraca `200` z pustym ciałem. Dlatego żądania są wysyłane sekwencyjnie z odstępem `--delay`.
- **Puste `200` są nieodróżnialne od „brak danych”** — serwer okresowo przestaje serwować archiwalne
  sezony. Scraper co `--canary-every` żądań odświeża *kanarka*: najstarszą kombinację, która już
  zwróciła dane. Jeśli kanarek zwróci pustkę, scraper czeka `--cooldown` i ponawia wszystkie
  podejrzane kombinacje z ostatniego okna zamiast uznać je za puste.

Dzięki temu sezony archiwalne nie znikają po cichu z wyniku. Zwiększenie `--delay` i zmniejszenie
`--canary-every` daje pełniejsze dane kosztem czasu.

---

## Scraper statystyk zawodników

```bash
pnpm scrape:stats
```

Skrypt [scrape-stats.ts](scripts/scrape-stats.ts) pobiera statystyki `stats_history` dla unikalnych
par `season` i `divisionId` z `competitions` w `data/all-matches.json`. Uwzględnia również wpisy,
które mają samą tabelę ligową. Skrypt pobiera kolejne tabele z domyślną przerwą trzech sekund.
Gdy serwer zaczyna zwracać puste tabele, skrypt sprawdza jedną z dostępnych już tabel. Jeśli i ona
jest pusta, robi przerwę i ponawia pobranie po odzyskaniu dostępu do archiwum.

Wynik zapisuje do `data/all-stats.json`. Każdy wpis w `competitions` zawiera sezon, dywizję, adres
źródłowy i wiersze `players` z danymi zawodników, punktami, bonusami i średnimi. Puste komórki
liczbowe mają wartość `null`. Pusta tabela daje `players: []`, a nieudane pobrania trafiają do `errors`.

Opcja `--delay` zmienia odstęp między żądaniami w milisekundach. Opcje `--input` i `--out` zmieniają
odpowiednio plik z listą rozgrywek i plik wyjściowy.

---

## Pobranie programów zawodów

Skrypt pobiera programy z adresów `detailsUrl` w `data/all-matches.json`, od sezonu 10 włącznie.
Obsługuje adresy `/lo?id=ID` oraz `/stsprog/lo?id=ID`. Mecze bez adresu programu są pomijane.

| Zakres | Polecenie | Domyślny plik JSON |
| --- | --- | --- |
| Wszystkie sezony od 10 | `pnpm scrape:programs --all` | `data/all-programs.json` |
| Wszystkie dywizje w sezonie 10 | `pnpm scrape:programs --season 10` | `data/programs-season-10.json` |
| Dywizja 1 sezonu 10 | `pnpm scrape:programs --season 10 --division 1` | `data/programs-season-10-division-1.json` |
| Mecz o `matchId` równym 331 | `pnpm scrape:programs --match 331` | `data/program-331.json` |

Każda pozycja w `programs` zawiera dane meczu z listy wyników i odczytany `program` z metadanymi
zawodów, składami i punktacją drużyn oraz biegami, czasami i dostępnymi adresami powtórek.
Symbole punktacji, takie jak `2*` i `w`, są zachowane. Puste komórki mają wartość `null`.
Pola `homeScore` i `awayScore` na poziomie meczu pochodzą z listy wyników.
Pola `program.home.score` i `program.away.score` pochodzą z tabel programu.

Skrypt pobiera strony kolejno, z odstępem 500 ms. Opcja `--delay` zmienia odstęp w milisekundach,
a opcje `--input` i `--out` ustawiają ścieżki plików. Nieudane pobrania lub odczyty trafiają
do tablicy `errors`, a skrypt zwraca wtedy kod zakończenia 1. Polecenie bez opcji wyświetla pomoc.

---

## Rozszerzanie konfiguracji ESLint

W aplikacji produkcyjnej warto włączyć reguły świadome typów:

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

Można też zainstalować [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) oraz [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom), aby dodać reguły specyficzne dla Reacta:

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
