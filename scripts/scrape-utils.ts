import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const ORIGIN = 'https://sts-pl.eu';
export const BASE_URL = `${ORIGIN}/ajax.php`;

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  oacute: 'ó',
  Oacute: 'Ó',
};

export function htmlText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, name: string) => {
      if (!name.startsWith('#')) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : entity;
      const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

interface FetchHtmlOptions {
  retryEmpty?: boolean;
  timeoutMs?: number;
}

export async function fetchHtml(url: string, options: FetchHtmlOptions = {}): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; program-zuzlowy-scraper/1.0)' },
        signal: options.timeoutMs === undefined ? undefined : AbortSignal.timeout(options.timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      const html = await response.text();
      if (options.retryEmpty && !html.trim()) throw new Error('Serwer zwrócił pustą odpowiedź');
      return html;
    } catch (error) {
      if (attempt >= 3) throw error;
      await sleep(500 * 2 ** attempt);
    }
  }
}

export async function writeJson(outPath: string, data: unknown): Promise<string> {
  const resolved = path.resolve(outPath);
  await mkdir(path.dirname(resolved), { recursive: true });
  const temporary = `${resolved}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    await rename(temporary, resolved);
  } finally {
    await rm(temporary, { force: true });
  }
  return resolved;
}
