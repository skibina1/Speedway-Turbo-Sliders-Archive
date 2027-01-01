import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { writeJson } from './scrape-utils.ts';

const INPUT_DIRECTORY = 'data/programs';
const OUTPUT_DIRECTORY = 'data/replays';
const DEFAULT_DELAY = 500;
const REPLAY_EXTENSION = /\.(tsr|tsz|zip|gz|7z|rar|replay)$/i;
const HELP = `Pobieranie powtórek biegów z plików programów

pnpm download:replays
pnpm download:replays --season 18 --match 3119

--input <katalog>   katalog programów (${INPUT_DIRECTORY})
--out <katalog>     katalog powtórek (${OUTPUT_DIRECTORY})
--season <numer>    pobierz tylko wskazany sezon
--match <ID>        pobierz tylko mecz o podanym matchId
--delay <ms>        odstęp między żądaniami (${DEFAULT_DELAY} ms)
--help              wyświetla tę instrukcję`;

interface ProgramsFile {
  programs: {
    season: number;
    matchId: number | null;
    homeTeam?: string;
    awayTeam?: string;
    program: { heats: { number: number; replayUrl: string | null }[] };
  }[];
}

interface ReplayTarget {
  season: number;
  matchId: number;
  homeTeam?: string;
  awayTeam?: string;
  heat: number;
  replayUrl: string;
}

class RateLimitError extends Error {}

function integerOption(flag: string, raw: string | undefined, min: number, max = Number.MAX_SAFE_INTEGER) {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`--${flag} musi być liczbą całkowitą z zakresu ${min}–${max}`);
  }
  return value;
}

async function loadTargets(input: string, season?: number, matchId?: number): Promise<ReplayTarget[]> {
  const files = (await readdir(input, { withFileTypes: true }))
    .filter((file) => file.isFile() && file.name.toLowerCase().endsWith('.json'))
    .map((file) => file.name)
    .sort();
  if (files.length === 0) throw new Error(`Brak plików JSON w ${input}`);

  const targets = new Map<string, ReplayTarget>();
  for (const file of files) {
    const filePath = path.join(input, file);
    const data = JSON.parse((await readFile(filePath, 'utf8')).replace(/^\uFEFF/, '')) as ProgramsFile | null;
    if (!Array.isArray(data?.programs)) throw new Error(`Plik ${filePath} musi zawierać tablicę programs`);

    for (const match of data.programs) {
      if (season !== undefined && match.season !== season) continue;
      if (matchId !== undefined && match.matchId !== matchId) continue;

      for (const { number: heat, replayUrl } of match.program.heats) {
        if (typeof replayUrl !== 'string' || !replayUrl.trim()) continue;
        if (!Number.isSafeInteger(match.season) || match.season < 0 ||
            match.matchId === null || !Number.isSafeInteger(match.matchId) || match.matchId < 1 ||
            !Number.isSafeInteger(heat) || heat < 1) {
          throw new Error(`Nieprawidłowy sezon, identyfikator meczu lub numer biegu w ${filePath}`);
        }

        const key = `${match.season}/${match.matchId}/${heat}`;
        targets.set(key, {
          season: match.season,
          matchId: match.matchId,
          homeTeam: match.homeTeam,
          awayTeam: match.awayTeam,
          heat,
          replayUrl,
        });
      }
    }
  }
  return [...targets.values()].sort((a, b) => a.season - b.season || a.matchId - b.matchId || a.heat - b.heat);
}

function teamFolderPart(team: string | undefined, fallback: string): string {
  const name = team?.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}-]+/gu, '_').replace(/^_|_$/g, '');
  return name || fallback;
}

function extensionFromName(name: string): string | undefined {
  try {
    name = decodeURIComponent(name);
  } catch {
    // The extension can still be read from a legacy filename.
  }
  return name.trim().replace(/"$/, '').match(REPLAY_EXTENSION)?.[0].toLowerCase();
}

function replayExtension(response: Response, data: Buffer): string {
  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const disposition = response.headers.get('content-disposition') ?? '';
  const attachedName = disposition.match(/(?:^|;)\s*filename\*\s*=\s*[^']*'[^']*'([^;]+)/i)?.[1];
  const plainName = disposition.match(/(?:^|;)\s*filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
  const extension = extensionFromName(attachedName ?? plainName?.[1] ?? plainName?.[2] ?? '') ??
    extensionFromName(new URL(response.url).pathname);
  const attachment = /^\s*attachment\b/i.test(disposition);
  const prefix = data.toString('utf8', 0, Math.min(512, data.length)).trimStart();
  const html = /^<(?:!doctype\s+html\b|!--|html\b|head\b|body\b|br\b|b\b|p\b|div\b|script\b)/i;
  const errorText = /^(?:brak\s|nie znaleziono\s|file not found\b|replay not found\b|not found\b|forbidden\b|(?:error|warning|notice|fatal error):)/i;
  if (!prefix || html.test(prefix) || errorText.test(prefix) ||
      contentType?.endsWith('/json') || contentType?.endsWith('+json')) {
    throw new Error('Serwer nie zwrócił pliku powtórki');
  }

  const signature = data.subarray(0, 4).toString('hex');
  if (signature === '504b0304' || signature === '504b0506' || signature === '504b0708') return '.zip';
  if (signature.startsWith('1f8b')) return '.gz';
  if (extension) return extension;
  if (attachment || /\/(?:octet-stream|force-download|x-download|download)$/.test(contentType ?? '')) {
    return '.tsr';
  }
  throw new Error(`Serwer nie zwrócił rozpoznanego pliku powtórki (${contentType ?? 'brak typu pliku'})`);
}

async function downloadReplay(replayUrl: string, delay: number): Promise<{ data: Buffer; extension: string }> {
  const url = new URL(replayUrl);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Nieprawidłowy adres powtórki');

  for (let attempt = 0; ; attempt++) {
    const wait = attempt === 0 ? delay : Math.max(delay, 1_000 * 2 ** (attempt - 1));
    if (wait > 0) await sleep(wait);

    let response: Response;
    let data: Buffer | undefined;
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; speedway-turbo-sliders-archive/1.0)' },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 200) {
        data = Buffer.from(await response.arrayBuffer());
      } else {
        await response.body?.cancel();
      }
    } catch (error) {
      if (attempt < 2) continue;
      throw error;
    }
    if (data) return { data, extension: replayExtension(response, data) };
    if (response.status === 429) {
      throw new RateLimitError('HTTP 429: serwer ograniczył liczbę żądań. Uruchom pobieranie ponownie po przerwie.');
    }
    if (response.status < 500 || attempt >= 2) throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
  }
}

async function downloadedHeats(directory: string): Promise<Set<string>> {
  try {
    const files = await readdir(directory, { withFileTypes: true });
    return new Set(files.filter((file) => file.isFile() && REPLAY_EXTENSION.test(file.name))
      .map((file) => path.parse(file.name).name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return new Set();
  }
}

async function saveReplay(file: string, data: Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.part`;
  try {
    await writeFile(temporary, data, { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      input: { type: 'string', default: INPUT_DIRECTORY },
      out: { type: 'string', default: OUTPUT_DIRECTORY },
      season: { type: 'string' },
      match: { type: 'string' },
      delay: { type: 'string', default: String(DEFAULT_DELAY) },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }
  const season = integerOption('season', values.season, 0);
  const matchId = integerOption('match', values.match, 1);
  const delay = integerOption('delay', values.delay, 0, 2_147_483_647) ?? DEFAULT_DELAY;
  if (path.relative(values.input, values.out) === '') throw new Error('Wybierz osobny katalog na powtórki');
  const targets = await loadTargets(values.input, season, matchId);
  if (!targets.length) {
    console.log('Brak linków do powtórek dla wybranego zakresu');
    return;
  }

  let downloaded = 0;
  let skipped = 0;
  let currentMatch = '';
  let matchDirectory = '';
  let existing = new Set<string>();
  const errors: (ReplayTarget & { error: string })[] = [];

  for (const [index, target] of targets.entries()) {
    const legacyDirectory = path.join(values.out, `season-${target.season}`, `match-${target.matchId}`);
    const filename = `heat-${String(target.heat).padStart(2, '0')}`;
    if (legacyDirectory !== currentMatch) {
      const home = teamFolderPart(target.homeTeam, 'home');
      const away = teamFolderPart(target.awayTeam, 'away');
      matchDirectory = `${legacyDirectory}-${home}_vs_${away}`;
      const [namedHeats, legacyHeats] = await Promise.all([
        downloadedHeats(matchDirectory),
        downloadedHeats(legacyDirectory),
      ]);
      existing = new Set([...namedHeats, ...legacyHeats]);
      currentMatch = legacyDirectory;
    }
    if (existing.has(filename)) {
      skipped++;
      continue;
    }

    const progress = `[${index + 1}/${targets.length}] sezon ${target.season}, mecz ${target.matchId}, bieg ${target.heat}`;
    let replay: Awaited<ReturnType<typeof downloadReplay>>;
    try {
      replay = await downloadReplay(target.replayUrl, delay);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push({ ...target, error: message });
      console.warn(`${progress} – ${message}`);
      if (error instanceof RateLimitError) break;
      continue;
    }
    await saveReplay(path.join(matchDirectory, filename + replay.extension), replay.data);
    downloaded++;
    console.log(progress);
  }

  const report = await writeJson(path.join(values.out, 'download-report.json'), {
    source: values.input,
    finishedAt: new Date().toISOString(),
    selection: { season, matchId },
    totals: {
      requested: targets.length,
      downloaded,
      skipped,
      failed: errors.length,
      remaining: targets.length - downloaded - skipped - errors.length,
    },
    errors,
  });
  console.log(`Pobrano: ${downloaded}, już zapisane: ${skipped}, błędy: ${errors.length}. Raport: ${report}`);
  if (errors.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
