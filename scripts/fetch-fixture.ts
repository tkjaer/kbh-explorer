/**
 * Dev-only: fetch a small sample of free-licensed records from kbhbilleder.dk using a headless Chromium
 * (their API sits behind a WAF JS challenge, so plain HTTP clients don't work).
 *
 *   npm run fixture                       # writes the fixtures below
 *   CHROMIUM_PATH=/path/to/chrome npm run fixture
 *
 * Outputs:
 *   fixtures/dev-sample.json        ~2000 normalized records (gitignored; served only by `vite dev`)
 *   public/sample.json              ~200 normalized records (committed; "Try sample data" + e2e)
 *   src/data/fixtures/raw-hits.json ~25 raw ES hits (committed; adapter tests)
 *
 * Only public-domain / CC-BY / "Ingen kendte rettigheder" metadata is fetched. No images are downloaded.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import {
  buildMeta,
  normalizeHit,
  SEARCH_PATH,
  SOURCE_FIELDS,
  SOURCE_ORIGIN,
  type EsHit,
} from '../src/data/kbhAdapter.ts';
import type { CatalogFile, PhotoRecord } from '../src/data/types.ts';
import { chromiumPath } from './chromium.ts';

const FREE = ['Ikke beskyttet af ophavsret - Public Domain', 'Ingen kendte rettigheder', 'CC-BY'];
const POOLS: [string, number][] = [
  ['kbhmuseum', 900],
  ['kbharkiv', 800],
  ['frbarkiv', 300],
];

const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage();
await page.goto(SOURCE_ORIGIN + '/', { waitUntil: 'networkidle', timeout: 60_000 });

const hits: EsHit[] = [];
for (const [pool, size] of POOLS) {
  const body = {
    size,
    _source: SOURCE_FIELDS,
    query: {
      function_score: {
        query: {
          bool: {
            filter: [
              { exists: { field: 'fylr_object_id' } },
              { terms: { 'license.raw': FREE } },
              { term: { 'pool.raw': pool } },
            ],
          },
        },
        random_score: { seed: 42, field: '_seq_no' },
      },
    },
  };
  const res = await page.evaluate(
    async ([path, b]) => {
      const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: b });
      return { status: r.status, json: await r.json() };
    },
    [SEARCH_PATH, JSON.stringify(body)] as const,
  );
  if (res.status !== 200) throw new Error(`HTTP ${res.status} for pool ${pool}`);
  hits.push(...res.json.hits.hits);
  console.log(`${pool}: ${res.json.hits.hits.length} hits`);
  await page.waitForTimeout(1500);
}
await browser.close();

const records = hits.map(normalizeHit).filter((r): r is PhotoRecord => !!r && FREE.includes(r.license));
records.sort((a, b) => a.id.localeCompare(b.id));
const file = (recs: PhotoRecord[]): CatalogFile => ({
  format: 'kbh-explorer-catalog',
  version: 1,
  meta: buildMeta(recs),
  records: recs,
});

mkdirSync('public', { recursive: true });
mkdirSync('fixtures', { recursive: true });
writeFileSync('fixtures/dev-sample.json', JSON.stringify(file(records)));

// Small committed sample: geolocated near Copenhagen, spread across pools and years.
const inCph = (r: PhotoRecord) => r.lat! > 55.55 && r.lat! < 55.8 && r.lon! > 12.35 && r.lon! < 12.75;
const small = records
  .filter((r) => r.lat !== undefined && inCph(r))
  .filter((_, i) => i % 9 === 0)
  .slice(0, 190);
small.push(...records.filter((r) => r.lat === undefined).slice(0, 10));
small.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync('public/sample.json', JSON.stringify(file(small)));

// Raw hits that cover the tricky shapes for adapter tests.
const want: [string, (h: EsHit) => boolean][] = [
  ['heading', (h) => typeof h._source.heading === 'number'],
  ['no geo', (h) => h._source.latitude == null],
  ['date range', (h) => !h._source.creation_time && !!h._source.creation_time_from],
  ['no date', (h) => !h._source.creation_time && !h._source.creation_time_from],
  ['estimated', (h) => !!h._source.creation_time_estimated],
  ['full date', (h) => !!h._source.creation_time?.day],
  ['no large', (h) => !h._source.frontside_images?.large && !h._source.frontside_images?.large_watermarked],
  ['approx', (h) => !!h._source.location_is_approximate],
  ['public domain', (h) => h._source.license === FREE[0]],
  ['ingen kendte', (h) => h._source.license === FREE[1]],
  ['cc-by', (h) => h._source.license === FREE[2]],
  ['frbarkiv', (h) => h._source.pool === 'frbarkiv'],
  ['long desc', (h) => (h._source.description ?? '').length > 400],
  ['many tags', (h) => (h._source.tags ?? []).length > 25],
];
const raw = new Map<string, EsHit>();
for (const [, pred] of want) {
  for (const h of hits.filter(pred).slice(0, 2)) raw.set(h._id, { _id: h._id, _source: h._source });
}
mkdirSync('src/data/fixtures', { recursive: true });
writeFileSync('src/data/fixtures/raw-hits.json', JSON.stringify([...raw.values()], null, 1) + '\n');

console.log(`dev-sample: ${records.length}, sample: ${small.length}, raw-hits: ${raw.size}`);
