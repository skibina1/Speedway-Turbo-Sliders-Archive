/** Run with pnpm scrape:stats. Uses the competitions listed in data/all-matches.json. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BASE_URL, ORIGIN, fetchHtml, htmlText, writeJson } from './scrape-utils.ts';

const DEFAULT_INPUT = 'data/all-matches.json';
const DEFAULT_OUTPUT = 'data/all-stats.json';
const COOLDOWN_MS = 60_000;
const MAX_COOLDOWNS = 5;

interface Target {
  season: number;
  divisionId: number;
}

export interface PlayerStats {
  position: number;
  player: string;
  playerId: number | null;
  profileUrl: string | null;
  team: string;
  matches: number | null;
  heats: number | null;
  threes: number | null;
  twos: number | null;
  ones: number | null;
  zeros: number | null;
  exclusions: number | null;
  points: number | null;
  bonus: number | null;
  totalPoints: number | null;
  averagePerMatch: number | null;
  averagePerHeat: number | null;
}

interface StatsCompetition extends Target {
  url: string;
  players: PlayerStats[];
}

interface StatsFailure extends Target {
  url: string;
  error: string;
}

async function loadTargets(inputPath: string): Promise<Target[]> {
  const json = (await readFile(inputPath, 'utf8')).replace(/^\uFEFF/, '');
  const input = JSON.parse(json) as { competitions?: Partial<Target>[] } | null;
  if (!Array.isArray(input?.competitions)) {
    throw new Error(`Plik ${inputPath} musi zawierać tablicę competitions`);
  }

  const targets = new Map<string, Target>();
  for (const [index, competition] of input.competitions.entries()) {
    const season = competition?.season;
    const divisionId = competition?.divisionId;
    if (
      typeof season !== 'number' || !Number.isSafeInteger(season) || season < 0 ||
      typeof divisionId !== 'number' || !Number.isSafeInteger(divisionId) || divisionId < 1
    ) {
      throw new Error(`Nieprawidłowy season lub divisionId w ${inputPath} (competitions[${index}])`);
    }
    targets.set(`${season}/${divisionId}`, { season, divisionId });
  }
  return [...targets.values()].sort((a, b) => a.season - b.season || a.divisionId - b.divisionId);
}

function parseNumber(value: string): number | null {
  const number = Number(value.replace(',', '.'));
  return value !== '' && Number.isFinite(number) ? number : null;
}

export function parsePlayerStats(html: string): PlayerStats[] {
  const table = html.match(
    /<table\b[^>]*\sid\s*=\s*(?:'all_stats'|"all_stats"|all_stats(?=[\s>]))[^>]*>([\s\S]*?)<\/table\s*>/i,
  )?.[1];
  if (table === undefined) throw new Error('Odpowiedź nie zawiera tabeli all_stats');

  const players: PlayerStats[] = [];
  for (const [, row] of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td\s*>/gi)].map((cell) => cell[1]);
    if (cells.length <= 1) continue; // The site adds a single-cell footer.
    if (cells.length !== 15) throw new Error(`Nieoczekiwana liczba kolumn statystyk: ${cells.length}`);

    const [rank, player, team, ...stats] = cells.map(htmlText);
    const position = parseNumber(rank);
    if (position === null || !Number.isSafeInteger(position) || position < 1) {
      throw new Error(`Nieprawidłowa pozycja w tabeli statystyk: ${rank}`);
    }

    const href = cells[1].match(/<a\b[^>]*\shref\s*=\s*['"]([^'"]+)['"]/i)?.[1];
    const uid = href?.match(/player\.php\?uid=(\d+)\b/)?.[1];
    const playerId = uid === undefined ? null : Number(uid);
    const [
      matches, heats, threes, twos, ones, zeros, exclusions, points, bonus, totalPoints,
      averagePerMatch, averagePerHeat,
    ] = stats.map(parseNumber);

    players.push({
      position,
      player,
      playerId,
      profileUrl: playerId === null ? null : `${ORIGIN}/player.php?uid=${playerId}`,
      team,
      matches,
      heats,
      threes,
      twos,
      ones,
      zeros,
      exclusions,
      points,
      bonus,
      totalPoints,
      averagePerMatch,
      averagePerHeat,
    });
  }
  return players;
}

async function fetchPlayers(url: string): Promise<PlayerStats[]> {
  return parsePlayerStats(await fetchHtml(url, { retryEmpty: true, timeoutMs: 30_000 }));
}

async function fetchWithArchiveCheck(
  url: string,
  controlUrl: string | undefined,
  delayMs: number,
): Promise<PlayerStats[] | null> {
  const players = await fetchPlayers(url);
  if (players.length > 0 || !controlUrl) return players;

  // The stats endpoint can return an empty table when the archive is overloaded.
  // Check a table that already returned rows during this run.
  await sleep(delayMs);
  const archiveIsAvailable = async () => {
    try {
      return (await fetchPlayers(controlUrl)).length > 0;
    } catch {
      return false;
    }
  };
  if (await archiveIsAvailable()) return players;

  for (let attempt = 0; attempt < MAX_COOLDOWNS; attempt++) {
    console.warn(`Archiwum statystyk zwraca puste tabele. Przerwa ${COOLDOWN_MS / 1000} s.`);
    await sleep(COOLDOWN_MS);
    if (await archiveIsAvailable()) {
      await sleep(delayMs);
      return fetchPlayers(url);
    }
  }
  return null;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', default: DEFAULT_INPUT },
      out: { type: 'string', default: DEFAULT_OUTPUT },
      delay: { type: 'string', default: '3000' },
    },
  });
  const delayMs = Number(values.delay);
  if (!/^\d+$/.test(values.delay) || delayMs > 2_147_483_647) {
    throw new Error('--delay musi być liczbą całkowitą z zakresu 0–2147483647 (ms)');
  }
  if (path.relative(values.input, values.out) === '' || path.relative(DEFAULT_INPUT, values.out) === '') {
    throw new Error('Plik statystyk musi mieć inną ścieżkę niż plik z meczami');
  }

  const targets = await loadTargets(values.input);
  const competitions: StatsCompetition[] = [];
  const errors: StatsFailure[] = [];
  let controlUrl: string | undefined;
  let archiveUnavailable = false;
  for (const [index, target] of targets.entries()) {
    const { season, divisionId } = target;
    const url = `${BASE_URL}?mode=stats_history&season=${season}&division_id=${divisionId}`;
    if (archiveUnavailable) {
      errors.push({ ...target, url, error: 'Pominięto po utracie dostępu do archiwum' });
      continue;
    }
    if (index > 0) await sleep(delayMs);
    const progress = `[${index + 1}/${targets.length}] sezon ${season} / dywizja ${divisionId}`;
    try {
      const players = await fetchWithArchiveCheck(url, controlUrl, delayMs);
      if (players === null) {
        archiveUnavailable = true;
        throw new Error('Archiwum statystyk nie wróciło po ponowieniach');
      }
      if (players.length > 0 && !controlUrl) controlUrl = url;
      competitions.push({ ...target, url, players });
      console.log(`${progress} – ${players.length} wierszy statystyk`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push({ ...target, url, error: message });
      console.warn(`${progress} – ${message}`);
    }
  }

  const totals = {
    requested: targets.length,
    competitions: competitions.length,
    withoutStats: competitions.filter(({ players }) => players.length === 0).length,
    playerRows: competitions.reduce((count, { players }) => count + players.length, 0),
  };
  const outPath = await writeJson(values.out, {
    source: values.input,
    scrapedAt: new Date().toISOString(),
    totals,
    competitions,
    errors,
  });
  console.log(`Zapisano ${totals.playerRows} wierszy statystyk do ${outPath}`);
  if (errors.length > 0) {
    console.warn(`Nie udało się zebrać statystyk dla ${errors.length} par sezon–dywizja`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
