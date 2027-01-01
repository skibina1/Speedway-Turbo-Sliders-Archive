/**
 * Scraper for sts-pl.eu league schedules/results.
 *
 * Run: pnpm scrape --season N --division D        - single season/division
 *      pnpm scrape --season N --all-divisions    - every division in one season
 *      pnpm scrape:all                           - every season x division combination
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://sts-pl.eu';
const BASE_URL = `${ORIGIN}/ajax.php`;

const MAX_SEASON = 36;
const MAX_DIVISION = 5;
const MAX_ATTEMPTS = 3;
const MAX_COOLDOWNS = 5;

/** Fallback probe until the crawl confirms an older combination that returns data. */
const CANARY = { season: 34, divisionId: 1 };

export interface Match {
  round: number;
  roundLabel: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  matchId: number | null;
  detailsUrl: string | null;
}

export interface StandingsRow {
  position: number;
  team: string;
  matches: number;
  points: number;
  bonus: number;
  wins: number;
  draws: number;
  losses: number;
  balance: number;
}

export interface Competition {
  season: number;
  divisionId: number;
  url: string;
  standings: StandingsRow[];
  matches: Match[];
}

export interface ScrapeResult extends Competition {
  source: string;
  scrapedAt: string;
}

export interface ScrapeFailure {
  season: number;
  divisionId: number;
  error: string;
}

export interface ScrapeAllResult {
  scrapedAt: string;
  seasonRange: [number, number];
  divisionRange: [number, number];
  totals: { competitions: number; matches: number; matchesWithResults: number };
  competitions: Competition[];
  errors: ScrapeFailure[];
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#039': "'",
};

function decodeEntities(input: string): string {
  return input.replace(/&(#?\w+);/g, (match, name: string) => ENTITIES[name] ?? match);
}

function stripTags(input: string): string {
  return input.replace(/<[^>]*>/g, ' ');
}

/** Turns a raw HTML chunk into a trimmed, single-spaced plain-text string. */
function text(html: string): string {
  return decodeEntities(stripTags(html)).replace(/\s+/g, ' ').trim();
}

function toInt(value: string): number {
  return Number.parseInt(value.replace(/[^\d-]/g, ''), 10);
}

export function buildUrl(season: number, divisionId: number): string {
  return `${BASE_URL}?mode=table_history&season=${season}&division_id=${divisionId}`;
}

function parseStandings(html: string): StandingsRow[] {
  const tableSection = html.split("id='div_table'")[1];
  if (!tableSection) return [];

  const rows: StandingsRow[] = [];
  for (const rowMatch of tableSection.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) =>
      text(cell[1]),
    );
    if (cells.length < 9) continue;

    const position = toInt(cells[0]);
    if (!Number.isFinite(position)) continue;

    rows.push({
      position,
      team: cells[1],
      matches: toInt(cells[2]),
      points: toInt(cells[3]),
      bonus: toInt(cells[4]),
      wins: toInt(cells[5]),
      draws: toInt(cells[6]),
      losses: toInt(cells[7]),
      balance: toInt(cells[8]),
    });
  }
  return rows;
}

function parseMatchBlock(block: string, round: number, roundLabel: string): Match | null {
  const home = block.match(/<div class='home'>([\s\S]*?)<\/div>/);
  const away = block.match(/<div class='away'>([\s\S]*?)<\/div>/);
  if (!home || !away) return null;

  // Scoped to the result div so the sibling "replays" link is never picked up.
  const resultBlock = block.match(/<div class='result'[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
  const score = text(resultBlock).match(/(\d+)\s*:\s*(\d+)/);
  // Result links differ across eras: /stsprog/lo?id=N, /lo?id=N or /history/<season>/....html
  const href = resultBlock.match(/href=['"]([^'"]+)['"]/)?.[1] ?? null;
  const matchId = href?.match(/\blo\?id=(\d+)/)?.[1] ?? null;

  return {
    round,
    roundLabel,
    homeTeam: text(home[1]),
    awayTeam: text(away[1]),
    homeScore: score ? Number(score[1]) : null,
    awayScore: score ? Number(score[2]) : null,
    matchId: matchId ? Number(matchId) : null,
    detailsUrl: href ? new URL(href, ORIGIN).toString() : null,
  };
}

export function parseMatches(html: string): Match[] {
  const roundChunks = html.split(/<div class='shiny_bar'>/).slice(1);
  const matches: Match[] = [];

  roundChunks.forEach((chunk, index) => {
    const labelEnd = chunk.indexOf('</div>');
    const roundLabel = text(chunk.slice(0, labelEnd));
    const roundNumber = toInt(roundLabel.match(/^\d+/)?.[0] ?? '') || index + 1;

    for (const block of chunk.slice(labelEnd).split(/<div class='bar team_/).slice(1)) {
      const match = parseMatchBlock(block, roundNumber, roundLabel);
      if (match) matches.push(match);
    }
  });

  return matches;
}

async function fetchHtml(url: string, retries = 3): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; program-zuzlowy-scraper/1.0)' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      return await response.text();
    } catch (error) {
      if (attempt >= retries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

export async function scrapeCompetition(season: number, divisionId: number): Promise<Competition> {
  const url = buildUrl(season, divisionId);
  const html = await fetchHtml(url);

  return {
    season,
    divisionId,
    url,
    standings: parseStandings(html),
    matches: parseMatches(html),
  };
}

export async function scrape(season: number, divisionId: number): Promise<ScrapeResult> {
  const competition = await scrapeCompetition(season, divisionId);
  return { source: competition.url, scrapedAt: new Date().toISOString(), ...competition };
}

function hasResults(competition: Competition): boolean {
  return competition.matches.some((match) => match.homeScore !== null);
}

/** The endpoint answers 200 with an empty body both for unused slots and when it is overloaded. */
function isEmpty(competition: Competition): boolean {
  return competition.matches.length === 0 && competition.standings.length === 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ScrapeAllOptions {
  minSeason?: number;
  maxSeason?: number;
  maxDivision?: number;
  delayMs?: number;
  canaryEvery?: number;
  cooldownMs?: number;
  onProgress?: (done: number, total: number, competition: Competition | null) => void;
  onNotice?: (message: string) => void;
}

interface Target {
  season: number;
  divisionId: number;
}

const targetKey = (target: Target): string => `${target.season}/${target.divisionId}`;

export async function scrapeAll(options: ScrapeAllOptions = {}): Promise<ScrapeAllResult> {
  const minSeason = options.minSeason ?? 0;
  const maxSeason = options.maxSeason ?? MAX_SEASON;
  const maxDivision = options.maxDivision ?? MAX_DIVISION;
  const delayMs = options.delayMs ?? 300;
  const canaryEvery = options.canaryEvery ?? 25;
  const cooldownMs = options.cooldownMs ?? 60_000;

  const queue: Target[] = [];
  for (let season = minSeason; season <= maxSeason; season++) {
    for (let divisionId = 1; divisionId <= maxDivision; divisionId++) {
      queue.push({ season, divisionId });
    }
  }

  const competitions = new Map<string, Competition>();
  const failures = new Map<string, ScrapeFailure>();
  const attempts = new Map<string, number>();

  const requeue = (targets: Target[]): number => {
    let requeued = 0;
    for (const target of targets) {
      const used = attempts.get(targetKey(target)) ?? 1;
      if (used < MAX_ATTEMPTS) {
        attempts.set(targetKey(target), used + 1);
        queue.push(target);
        requeued++;
      }
    }
    return requeued;
  };

  /**
   * Only archive seasons go missing, so probe the oldest combination already known to
   * return data; an empty answer there means the server is currently dropping archive data.
   */
  let canary: Target = CANARY;

  const serverIsHealthy = async (): Promise<boolean> => {
    try {
      return !isEmpty(await scrapeCompetition(canary.season, canary.divisionId));
    } catch {
      return false;
    }
  };

  let unconfirmedEmpty: Target[] = [];
  let sinceCanary = 0;

  const runCanary = async (): Promise<void> => {
    sinceCanary = 0;
    if (await serverIsHealthy()) {
      unconfirmedEmpty = [];
      return;
    }

    for (let wait = 0; wait < MAX_COOLDOWNS; wait++) {
      options.onNotice?.(
        `Serwer zwraca puste odpowiedzi — przerwa ${Math.round(cooldownMs / 1000)}s`,
      );
      await sleep(cooldownMs);
      if (await serverIsHealthy()) break;
    }

    const requeued = requeue(unconfirmedEmpty);
    if (requeued > 0) options.onNotice?.(`Ponawiam ${requeued} podejrzanych kombinacji`);
    unconfirmedEmpty = [];
  };

  for (let index = 0; index < queue.length; index++) {
    const target = queue[index];
    let scraped: Competition | null = null;

    try {
      const competition = await scrapeCompetition(target.season, target.divisionId);
      failures.delete(targetKey(target));

      if (isEmpty(competition)) {
        unconfirmedEmpty.push(target);
      } else if (hasResults(competition)) {
        competitions.set(targetKey(target), competition);
        scraped = competition;
        if (canary === CANARY) canary = target;
      }
    } catch (error) {
      failures.set(targetKey(target), { ...target, error: String(error) });
      requeue([target]);
    }

    options.onProgress?.(index + 1, queue.length, scraped);

    if (++sinceCanary >= canaryEvery) await runCanary();
    await sleep(delayMs);
  }

  if (unconfirmedEmpty.length > 0) await runCanary();

  const found = [...competitions.values()].sort(
    (a, b) => a.season - b.season || a.divisionId - b.divisionId,
  );

  return {
    scrapedAt: new Date().toISOString(),
    seasonRange: [minSeason, maxSeason],
    divisionRange: [1, maxDivision],
    totals: {
      competitions: found.length,
      matches: found.reduce((sum, c) => sum + c.matches.length, 0),
      matchesWithResults: found.reduce(
        (sum, c) => sum + c.matches.filter((m) => m.homeScore !== null).length,
        0,
      ),
    },
    competitions: found,
    errors: [...failures.values()].sort((a, b) => a.season - b.season || a.divisionId - b.divisionId),
  };
}

function getFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function getArg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

async function writeJson(outPath: string, data: unknown): Promise<string> {
  const resolved = path.resolve(outPath);
  await mkdir(path.dirname(resolved), { recursive: true });
  await writeFile(resolved, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return resolved;
}

async function scrapeAllToFile(season?: number): Promise<void> {
  const maxSeason = season ?? Number(getArg('max-season', String(MAX_SEASON)));
  const result = await scrapeAll({
    minSeason: season ?? 0,
    maxSeason,
    maxDivision: Number(getArg('max-division', String(MAX_DIVISION))),
    delayMs: Number(getArg('delay', '300')),
    canaryEvery: Number(getArg('canary-every', '25')),
    cooldownMs: Number(getArg('cooldown', '60000')),
    onProgress: (done, total, competition) => {
      if (competition) {
        console.log(
          `[${done}/${total}] sezon ${competition.season} / dywizja ${competition.divisionId}: ` +
            `${competition.matches.length} meczów`,
        );
      } else if (done % 100 === 0 || done === total) {
        console.log(`[${done}/${total}] ...`);
      }
    },
    onNotice: (message) => console.log(message),
  });

  const defaultOut = season === undefined ? 'data/all-matches.json' : `data/sezon-${season}-dywizje.json`;
  const resolved = await writeJson(getArg('out', defaultOut), result);
  console.log(
    `Saved ${result.totals.competitions} competitions, ${result.totals.matches} matches ` +
      `(${result.totals.matchesWithResults} with results) to ${resolved}`,
  );
  if (result.errors.length > 0) {
    console.warn(`Skipped ${result.errors.length} combinations that returned an error`);
  }
}

async function main(): Promise<void> {
  if (getFlag('all-divisions')) {
    const season = Number(getArg('season', '34'));
    if (!Number.isInteger(season) || season < 0 || season > MAX_SEASON) {
      throw new Error(`Season must be an integer from 0 to ${MAX_SEASON}`);
    }
    await scrapeAllToFile(season);
    return;
  }

  if (getFlag('all')) {
    await scrapeAllToFile();
    return;
  }

  const result = await scrape(Number(getArg('season', '34')), Number(getArg('division', '1')));
  const resolved = await writeJson(getArg('out', 'data/matches.json'), result);
  const played = result.matches.filter((m) => m.homeScore !== null).length;
  console.log(
    `Saved ${result.matches.length} matches (${played} with results) and ` +
      `${result.standings.length} standings rows to ${resolved}`,
  );
}

if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
