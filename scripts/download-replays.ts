import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs, promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { writeJson } from './scrape-utils.ts';

const INPUT_DIRECTORY = 'data/programs';
const OUTPUT_DIRECTORY = 'data/replays';
const DEFAULT_DELAY = 500;
const ARCHIVE_NAME = 'replays.tar.gz';
const REPLAY_EXTENSION = /\.(tsr|tsz|zip|gz|7z|rar|replay)$/i;
const runTar = promisify(execFile);
const gunzipReplay = promisify(gunzip);
const HELP = `Pobieranie powtórek biegów z plików programów do jednego ${ARCHIVE_NAME} na mecz

pnpm download:replays
pnpm download:replays --season 18
pnpm download:replays --season 18 --match 3119

--input <katalog>   katalog programów (${INPUT_DIRECTORY})
--out <katalog>     katalog powtórek (${OUTPUT_DIRECTORY})
--season <numer>    ogranicz pobieranie do wskazanego sezonu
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
    const fileSeason = /^programs-season-(\d+)(?:-division-\d+)?\.json$/i.exec(file)?.[1];
    if (season !== undefined && fileSeason !== undefined && season !== Number(fileSeason)) continue;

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

function binaryExtension(data: Buffer): string | undefined {
  const signature = data.subarray(0, 4).toString('hex');
  if (signature === '504b0304' || signature === '504b0506' || signature === '504b0708') return '.zip';
  if (signature.startsWith('1f8b')) return '.gz';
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

  const detectedExtension = binaryExtension(data) ?? extension;
  if (detectedExtension) return detectedExtension;
  if (attachment || /\/(?:octet-stream|force-download|x-download|download)$/.test(contentType ?? '')) {
    return '.tsr';
  }
  throw new Error(`Serwer nie zwrócił rozpoznanego pliku powtórki (${contentType ?? 'brak typu pliku'})`);
}

async function unpackReplay(data: Buffer, extension: string): Promise<{ data: Buffer; extension: string }> {
  if (!data.length) throw new Error('Plik powtórki jest pusty');
  if (extension !== '.gz') return { data, extension };

  // The replay endpoint commonly sends a TSR file wrapped in gzip.
  while (binaryExtension(data) === '.gz') {
    data = await gunzipReplay(data);
  }
  if (!data.length) throw new Error('Plik powtórki po rozpakowaniu jest pusty');
  return { data, extension: binaryExtension(data) ?? '.tsr' };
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
    if (data) return unpackReplay(data, replayExtension(response, data));
    if (response.status === 429) {
      throw new RateLimitError('HTTP 429: serwer ograniczył liczbę żądań. Uruchom pobieranie ponownie po przerwie.');
    }
    if (response.status < 500 || attempt >= 2) throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
  }
}

function heatFiles(names: string[]): Map<string, string> {
  const files = new Map<string, string>();
  for (const name of names) {
    const heat = name.replace(REPLAY_EXTENSION, '');
    if (heat !== name && /^heat-\d+$/.test(heat)) files.set(heat, name);
  }
  return files;
}

async function downloadedHeats(directory: string): Promise<Map<string, string>> {
  try {
    const files = await readdir(directory, { withFileTypes: true });
    return heatFiles(files.filter((file) => file.isFile()).map((file) => file.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return new Map();
  }
}

async function archivedHeats(archive: string): Promise<Map<string, string>> {
  try {
    await access(archive);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return new Map();
  }

  const { stdout } = await runTar('tar', ['-tzf', archive], { windowsHide: true });
  const names = stdout.split(/\r?\n/).filter(Boolean);
  const files = heatFiles(names);
  if (files.size !== names.length) {
    throw new Error(`Archiwum zawiera nieoczekiwane pliki (${archive})`);
  }
  return files;
}

async function saveArchive(
  archive: string,
  archived: Map<string, string>,
  pendingDirectory: string,
  pending: Map<string, string>,
): Promise<void> {
  const directory = await mkdtemp(path.join(path.dirname(archive), '.replays-pack-'));
  const temporaryArchive = path.join(directory, ARCHIVE_NAME);
  const files = new Map([...archived, ...pending]);

  try {
    for (const [heat, name] of files) {
      const file = path.join(directory, name);
      if (pending.has(heat)) {
        await copyFile(path.join(pendingDirectory, name), file);
      } else {
        const { stdout: data } = await runTar('tar', ['-xOzf', archive, '--', name], {
          encoding: 'buffer', maxBuffer: Infinity, windowsHide: true,
        });
        if (!data.length) throw new Error(`Pusta powtórka w archiwum (${name})`);
        await writeFile(file, data, { flag: 'wx' });
      }
    }

    const names = [...files.values()].sort();
    await runTar('tar', ['-czf', temporaryArchive, '-C', directory, '--', ...names], { windowsHide: true });
    await rename(temporaryArchive, archive);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function clearPendingReplays(directory: string, pending: Map<string, string>): Promise<void> {
  await Promise.all([...pending.values()].map((name) => rm(path.join(directory, name), { force: true })));
  try {
    await rmdir(directory);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') throw error;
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
  try {
    await runTar('tar', ['--version'], { windowsHide: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error('Do tworzenia archiwów powtórek potrzebne jest polecenie tar.', { cause: error });
  }

  const matches = new Map<string, ReplayTarget[]>();
  for (const target of targets) {
    const key = `${target.season}/${target.matchId}`;
    const group = matches.get(key) ?? [];
    group.push(target);
    matches.set(key, group);
  }

  let downloaded = 0;
  let skipped = 0;
  const errors: (ReplayTarget & { error: string })[] = [];

  for (const group of matches.values()) {
    const [match] = group;
    const legacyDirectory = path.resolve(values.out, `season-${match.season}`, `match-${match.matchId}`);
    const home = teamFolderPart(match.homeTeam, 'home');
    const away = teamFolderPart(match.awayTeam, 'away');
    const matchDirectory = `${legacyDirectory}-${home}_vs_${away}`;
    const archive = path.join(matchDirectory, ARCHIVE_NAME);
    const pendingDirectory = path.join(matchDirectory, '.replays-pending');
    const [archived, pending, namedHeats, legacyHeats] = await Promise.all([
      archivedHeats(archive),
      downloadedHeats(pendingDirectory),
      downloadedHeats(matchDirectory),
      downloadedHeats(legacyDirectory),
    ]);
    let complete = true;
    let rateLimited = false;

    for (const target of group) {
      const heat = `heat-${String(target.heat).padStart(2, '0')}`;
      if (archived.has(heat) || pending.has(heat)) {
        skipped++;
        continue;
      }

      const savedName = namedHeats.get(heat) ?? legacyHeats.get(heat);
      const savedDirectory = namedHeats.has(heat) ? matchDirectory : legacyDirectory;
      const localFile = savedName && path.join(savedDirectory, savedName);
      const index = downloaded + skipped + errors.length + 1;
      const progress = `[${index}/${targets.length}] sezon ${target.season}, mecz ${target.matchId}, bieg ${target.heat}`;
      try {
        const replay = localFile
          ? await unpackReplay(await readFile(localFile), path.extname(localFile).toLowerCase())
          : await downloadReplay(target.replayUrl, delay);
        const name = heat + replay.extension;
        await saveReplay(path.join(pendingDirectory, name), replay.data);
        pending.set(heat, name);
        if (localFile) {
          skipped++;
        } else {
          downloaded++;
          console.log(progress);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push({ ...target, error: message });
        console.warn(`${progress} – ${message}`);
        complete = false;
        if (error instanceof RateLimitError) {
          rateLimited = true;
          break;
        }
      }
    }

    if (complete && pending.size > 0) {
      const additions = new Map([...pending].filter(([heat]) => !archived.has(heat)));
      if (additions.size > 0) {
        await saveArchive(archive, archived, pendingDirectory, additions);
        console.log(`Zapisano archiwum meczu ${match.matchId} w ${archive}`);
      }
      await clearPendingReplays(pendingDirectory, pending);
    }
    if (rateLimited) break;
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
