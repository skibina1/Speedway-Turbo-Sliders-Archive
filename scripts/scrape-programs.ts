import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Competition, Match } from './scrape-matches.ts';
import { fetchHtml, htmlText, writeJson } from './scrape-utils.ts';

const MIN_SEASON = 10;
const DEFAULT_INPUT = 'data/all-matches.json';
const DEFAULT_DELAY = '500';
const HELMET_COLORS = ['red', 'blue', 'white', 'yellow'];
const HELP = `Pobieranie programów zawodów od sezonu ${MIN_SEASON}

pnpm scrape:programs --all
pnpm scrape:programs --season 10
pnpm scrape:programs --season 10 --division 1
pnpm scrape:programs --match 331

--input <plik>     plik z meczami (${DEFAULT_INPUT})
--out <plik>       ścieżka zapisu; dla --all użyj wzorca {season}
--delay <ms>       odstęp między pobraniami (${DEFAULT_DELAY} ms)
--help             wyświetla tę instrukcję`;

interface Cell {
  attributes: string;
  html: string;
  text: string;
}

interface ProgramTarget extends Match {
  season: number;
  divisionId: number;
  detailsUrl: string;
}

interface Selection {
  season?: number;
  divisionId?: number;
  matchId?: number;
}

function attribute(attributes: string, name: string): string | undefined {
  const match = attributes.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function hasClass(cell: Cell | undefined, name: string): boolean {
  return cell !== undefined && (attribute(cell.attributes, 'class') ?? '').split(/\s+/).includes(name);
}

function readRows(table: string): Cell[][] {
  return [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].map(([, row]) =>
    [...row.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]\s*>/gi)].map(([, attributes, html]) => ({
      attributes,
      html,
      text: htmlText(html),
    })),
  );
}

function numericValue(text: string | undefined): number | null {
  if (!text) return null;
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function heatResult(cell: Cell | undefined): string | null {
  return cell?.text.replace(/\s+\*/g, '*') || null;
}

function parseInfo(rows: Cell[][]) {
  const fields = new Map<string, string[]>();
  for (const row of rows) {
    for (const [index, cell] of row.entries()) {
      const icon = cell.html.match(/\bicon_(div|ref|date|track|ncd)\.(?:png|gif)\b/i)?.[1];
      const value = row[index + 1]?.text;
      if (!icon || !value) continue;
      fields.set(icon, [...(fields.get(icon) ?? []), value]);
    }
  }
  return {
    title: fields.get('div')?.[0] ?? null,
    referees: fields.get('ref') ?? [],
    date: fields.get('date')?.[0] ?? null,
    track: fields.get('track')?.[0] ?? null,
    bestTime: fields.get('ncd')?.[0] ?? null,
  };
}

function parseTeam(rows: Cell[][]) {
  const [[name, score]] = rows;
  const riders = rows.slice(2)
    .filter(([number, rider]) => hasClass(number, 'heady') && hasClass(rider, 'rider'))
    .map((row) => {
      const [number, rider] = row;
      const [total, average] = row.slice(-2);
      const points = total.text.match(/^(-?\d+)(?:\s*\+\s*(\d+))?$/);
      return {
        number: numericValue(number.text),
        rider: rider.text || null,
        results: row.slice(2, -2).map(heatResult),
        total: total.text || null,
        points: points ? Number(points[1]) : null,
        bonus: points ? Number(points[2] ?? 0) : null,
        averagePerHeat: numericValue(average.text),
      };
    });
  return { name: name.text || null, score: numericValue(score.text), riders };
}

function parseHeat(rows: Cell[][], detailsUrl: string) {
  const numberCell = rows[0][0];
  const number = numericValue(numberCell.text);
  if (number === null || !Number.isSafeInteger(number) || number < 1) {
    throw new Error(`Nieprawidłowy numer biegu (${numberCell.text})`);
  }

  const link = numberCell.html.match(/<a\b([^>]*)>/i)?.[1];
  const href = link === undefined ? undefined : attribute(link, 'href');
  const cells = rows.flat();
  const time = cells.find((cell) => hasClass(cell, 'blacky'));
  const [home = null, away = null, homeTotal = null, awayTotal = null] = cells
    .filter((cell) => cell !== numberCell && hasClass(cell, 'heat_back'))
    .map((cell) => numericValue(cell.text));

  const riders = rows.flatMap((row) => {
    const index = row.findIndex((cell) => HELMET_COLORS.some((color) => hasClass(cell, color)));
    if (index === -1) return [];
    const [helmet, rider, substitute, result] = row.slice(index, index + 4);
    return [{
      number: numericValue(helmet.text),
      helmet: HELMET_COLORS.find((color) => hasClass(helmet, color)),
      rider: rider?.text || null,
      substitute: substitute?.text || null,
      result: heatResult(result),
    }];
  });

  return {
    number,
    timeSeconds: numericValue(time?.text),
    replayUrl: href ? new URL(href, detailsUrl).href : null,
    homeScore: home,
    awayScore: away,
    homeTotal,
    awayTotal,
    riders,
  };
}

export function parseProgram(html: string, detailsUrl: string) {
  // The program also embeds hidden connection data in some rider cells.
  const markup = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<span\b[^>]*\bip_row\b[^>]*>[\s\S]*?<\/span\s*>/gi, '');
  const tables = [...markup.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table\s*>/gi)];
  const info = tables.find(([, attributes]) => attribute(attributes, 'id') === 'basic_info');
  const teamTables = tables
    .filter(([, attributes]) => (attribute(attributes, 'class') ?? '').split(/\s+/).includes('team_table'))
    .map(([, , table]) => readRows(table));
  const lineups = teamTables.filter(([firstRow]) => hasClass(firstRow?.[0], 'team') && hasClass(firstRow?.[1], 'team'));
  if (!info || lineups.length !== 2) {
    throw new Error('Odpowiedź nie zawiera nagłówka i dwóch składów programu zawodów');
  }
  const [home, away] = lineups.map(parseTeam);
  const heats = teamTables
    .filter(([firstRow]) => hasClass(firstRow?.[0], 'heat_back'))
    .map((rows) => parseHeat(rows, detailsUrl))
    .sort((a, b) => a.number - b.number);
  return { ...parseInfo(readRows(info[2])), home, away, heats };
}

function integerOption(flag: string, raw: string | undefined, minimum: number, maximum = Number.MAX_SAFE_INTEGER) {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`--${flag} musi być liczbą całkowitą z zakresu ${minimum}–${maximum}`);
  }
  return value;
}

async function loadTargets(inputPath: string, selection: Selection): Promise<ProgramTarget[]> {
  const json = (await readFile(inputPath, 'utf8')).replace(/^\uFEFF/, '');
  const input = JSON.parse(json) as { competitions?: Pick<Competition, 'season' | 'divisionId' | 'matches'>[] } | null;
  if (!Array.isArray(input?.competitions)) {
    throw new Error(`Plik ${inputPath} musi zawierać tablicę competitions`);
  }

  const targets = new Map<string, ProgramTarget>();
  for (const { season, divisionId, matches } of input.competitions) {
    if (season < MIN_SEASON || (selection.season !== undefined && season !== selection.season)) continue;
    if (selection.divisionId !== undefined && divisionId !== selection.divisionId) continue;
    for (const match of matches) {
      const { detailsUrl, matchId } = match;
      if (!detailsUrl || (selection.matchId !== undefined && matchId !== selection.matchId)) continue;
      targets.set(detailsUrl, { ...match, season, divisionId, detailsUrl });
    }
  }
  return [...targets.values()].sort((a, b) => a.season - b.season || a.divisionId - b.divisionId || a.round - b.round);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      all: { type: 'boolean' },
      season: { type: 'string' },
      division: { type: 'string' },
      match: { type: 'string' },
      input: { type: 'string', default: DEFAULT_INPUT },
      out: { type: 'string' },
      delay: { type: 'string', default: DEFAULT_DELAY },
      help: { type: 'boolean' },
    },
  });
  if (values.help || process.argv.length === 2) {
    console.log(HELP);
    return;
  }

  const season = integerOption('season', values.season, MIN_SEASON);
  const divisionId = integerOption('division', values.division, 1);
  const matchId = integerOption('match', values.match, 1);
  const delayMs = integerOption('delay', values.delay, 0, 2_147_483_647);
  const scopes = [values.all, season !== undefined, matchId !== undefined];
  if (scopes.filter(Boolean).length !== 1 || (divisionId !== undefined && season === undefined)) {
    throw new Error('Wybierz jeden tryb: --all, --season N (opcjonalnie --division D) lub --match ID');
  }

  let defaultOut = 'data/programs/programs-season-{season}.json';
  if (matchId !== undefined) defaultOut = `data/programs/program-${matchId}.json`;
  if (season !== undefined) {
    const divisionSuffix = divisionId === undefined ? '' : `-division-${divisionId}`;
    defaultOut = `data/programs/programs-season-${season}${divisionSuffix}.json`;
  }
  const output = values.out ?? defaultOut;

  const targets = await loadTargets(values.input, { season, divisionId, matchId });
  if (targets.length === 0) {
    throw new Error(`Brak pasujących meczów z detailsUrl w sezonach od ${MIN_SEASON}`);
  }
  const outputPaths = values.all
    ? [...new Set(targets.map(({ season: targetSeason }) => targetSeason))]
      .map((targetSeason) => seasonOutputPath(output, targetSeason))
    : [output];
  if ([values.input, DEFAULT_INPUT].some((input) =>
    outputPaths.some((outputPath) => path.resolve(input) === path.resolve(outputPath)))) {
    throw new Error('Podaj osobną ścieżkę zapisu JSON dla programów zawodów');
  }

  const programs: (ProgramTarget & { program: ReturnType<typeof parseProgram> })[] = [];
  const errors: (ProgramTarget & { error: string })[] = [];
  for (const [index, target] of targets.entries()) {
    if (index > 0) await sleep(delayMs);
    const progress = `[${index + 1}/${targets.length}] sezon ${target.season}, dywizja ${target.divisionId}, mecz ${target.matchId ?? target.detailsUrl}`;
    try {
      const html = await fetchHtml(target.detailsUrl, { retryEmpty: true, timeoutMs: 30_000 });
      programs.push({ ...target, program: parseProgram(html, target.detailsUrl) });
      console.log(progress);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push({ ...target, error: message });
      console.warn(`${progress} – ${message}`);
    }
  }

  const scrapedAt = new Date().toISOString();
  if (values.all) {
    const seasons = [...new Set([...programs, ...errors].map(({ season: itemSeason }) => itemSeason))]
      .sort((a, b) => a - b);
    for (const currentSeason of seasons) {
      const seasonPrograms = programs.filter(({ season: itemSeason }) => itemSeason === currentSeason);
      const seasonErrors = errors.filter(({ season: itemSeason }) => itemSeason === currentSeason);
      const requested = seasonPrograms.length + seasonErrors.length;
      const outPath = await writeJson(seasonOutputPath(output, currentSeason), {
        source: values.input,
        scrapedAt,
        totals: { requested, programs: seasonPrograms.length, errors: seasonErrors.length },
        programs: seasonPrograms,
        errors: seasonErrors,
      });
      console.log(`Zapisano ${seasonPrograms.length}/${requested} programów sezonu ${currentSeason} do ${outPath}`);
    }
  } else {
    const outPath = await writeJson(output, {
      source: values.input,
      scrapedAt,
      totals: { requested: targets.length, programs: programs.length, errors: errors.length },
      programs,
      errors,
    });
    console.log(`Zapisano ${programs.length}/${targets.length} programów do ${outPath}`);
  }
  if (errors.length > 0) process.exitCode = 1;
}

function seasonOutputPath(output: string, season: number): string {
  if (output.includes('{season}')) return output.replaceAll('{season}', String(season));
  const extension = path.extname(output);
  const stem = extension ? output.slice(0, -extension.length) : output;
  return `${stem}-season-${season}${extension || '.json'}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
