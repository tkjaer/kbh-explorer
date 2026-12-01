import { describe, expect, it } from 'vitest';
import raw from './fixtures/raw-hits.json';
import {
  buildPageQuery,
  fullUrl,
  largeUrl,
  normalizeHit,
  parsePage,
  sourceUrl,
  thumbUrl,
  type EsHit,
  type EsResponse,
} from './kbhAdapter.ts';
import { validateRecord } from './validate.ts';

const hits = raw as unknown as EsHit[];
const IMG =
  'https://fylr.kbhbilleder.dk/api/v1/objects/uuid/fbae8406-6b7c-4be6-b34f-37fd2153867c/file/id/523563/file_version/name/';

const protectedHit: EsHit = {
  _id: 'kbharkiv-247231',
  _source: {
    id: 247231,
    pool: 'kbharkiv',
    pool_name: 'Københavns Stadsarkiv',
    license: 'Beskyttet af ophavsret',
    copyright: 'VISDA',
    description: 'En tårnlignende bygning på kaj.',
    original_material: 'Foto',
    creator: ['Ukendt'],
    creator_with_types: { Fotograf: ['Ukendt'] },
    heading: 8.98772775161683,
    short_title: 'Københavns Frihavn',
    street_name: '',
    place: 'Frihavnen',
    tags: ['Pullert', 'Ladetårn', 'Pullert', ' '],
    frontside_images: {
      large_watermarked: { url: IMG + 'huge_watermark', width: 1547, height: 2000 },
      medium_watermarked: { url: IMG + 'preview_watermark', width: 774, height: 1000 },
      thumbnail: { url: IMG + 'api_500px', width: 387, height: 500 },
    },
    location_is_approximate: false,
    latitude: 55.69987631280975,
    longitude: 12.596250487840734,
    last_modified: { year: 2025, month: 7, day: 1, timestamp: '2025-07-01T02:16:21Z' },
  },
};

describe('normalizeHit', () => {
  it('normalizes a protected, watermarked photo', () => {
    const r = normalizeHit(protectedHit)!;
    expect(r).toMatchObject({
      id: 'kbharkiv-247231',
      pool: 'kbharkiv',
      institution: 'Københavns Stadsarkiv',
      title: 'Københavns Frihavn',
      license: 'Beskyttet af ophavsret',
      copyright: 'VISDA',
      creators: [{ name: 'Ukendt', role: 'Fotograf' }],
      tags: ['Pullert', 'Ladetårn'],
      lat: 55.699876,
      lon: 12.59625,
      heading: 9,
      place: 'Frihavnen',
      modified: '2025-07-01T02:16:21Z',
    });
    expect(r.street).toBeUndefined();
    expect(r.year).toBeUndefined();
    expect(thumbUrl(r.image)).toBe(IMG + 'api_500px');
    expect(largeUrl(r.image)).toBe(IMG + 'huge_watermark');
    expect(r.image).toMatchObject({ w: 387, h: 500 });
    expect(r.image.full).toBeUndefined();
    expect(fullUrl(r.image)).toBeNull();
  });

  it('falls back from large to medium to thumbnail', () => {
    const fi = { ...protectedHit._source.frontside_images };
    delete fi.large_watermarked;
    const m = normalizeHit({ ...protectedHit, _source: { ...protectedHit._source, frontside_images: fi } })!;
    expect(largeUrl(m.image)).toBe(IMG + 'preview_watermark');
    delete fi.medium_watermarked;
    const t = normalizeHit({ ...protectedHit, _source: { ...protectedHit._source, frontside_images: fi } })!;
    expect(largeUrl(t.image)).toBe(IMG + 'api_500px');
  });

  it('drops records without thumbnail, foreign image hosts, film and audio', () => {
    const s = protectedHit._source;
    expect(normalizeHit({ ...protectedHit, _source: { ...s, frontside_images: {} } })).toBeNull();
    expect(
      normalizeHit({
        ...protectedHit,
        _source: { ...s, frontside_images: { thumbnail: { url: 'https://evil.example/x.jpg', width: 1, height: 1 } } },
      }),
    ).toBeNull();
    expect(normalizeHit({ ...protectedHit, _source: { ...s, original_material: 'Film' } })).toBeNull();
    expect(normalizeHit({ ...protectedHit, _source: { ...s, file_format: 'mp3' } })).toBeNull();
  });

  it('handles every committed raw hit and produces valid records', () => {
    for (const h of hits) {
      const r = normalizeHit(h);
      expect(r, h._id).not.toBeNull();
      expect(r!.id).toBe(h._id);
      expect(validateRecord(JSON.parse(JSON.stringify(r)))).toEqual(r);
    }
  });

  it('parses string years, date ranges and partial dates', () => {
    const byId = new Map(hits.map((h) => [h._id, normalizeHit(h)!]));
    expect(byId.get('kbhmuseum-355105')).toMatchObject({ year: 1992 });
    expect(byId.get('kbhmuseum-355101')).toMatchObject({ year: 1953, month: 4, day: 14 });
    expect(byId.get('kbharkiv-436782')).toMatchObject({ year: 1912, month: 8 });
    expect(byId.get('kbharkiv-436782')!.day).toBeUndefined();
    expect(byId.get('kbhmuseum-355041')).toMatchObject({ year: 1902, yearTo: 1917, estimated: true });
    expect(byId.get('kbhmuseum-354775')!.yearTo).toBeUndefined();
    expect(byId.get('kbhmuseum-355108')!.year).toBeUndefined();
  });

  it('trims long descriptions and caps tags', () => {
    const long = normalizeHit(hits.find((h) => (h._source.description ?? '').length > 400)!)!;
    expect(long.desc!.length).toBeLessThanOrEqual(301);
    expect(long.desc!.endsWith('…')).toBe(true);
    for (const h of hits) expect(normalizeHit(h)!.tags.length).toBeLessThanOrEqual(20);
  });

  it('omits coordinates when missing', () => {
    const r = normalizeHit(hits.find((h) => h._source.latitude == null)!)!;
    expect(r.lat).toBeUndefined();
    expect(r.heading).toBeUndefined();
  });
});

describe('query + pagination', () => {
  it('builds a stable search_after query', () => {
    const q = buildPageQuery({ searchAfter: [5, 'kbharkiv'], size: 10, licenses: ['CC-BY'] });
    expect(q.size).toBe(10);
    expect(q.search_after).toEqual([5, 'kbharkiv']);
    expect(q.sort).toEqual([{ id: { order: 'asc', unmapped_type: 'long' } }, { 'pool.raw': { order: 'asc' } }]);
    expect(JSON.stringify(q.query)).toContain('fylr_object_id');
    expect(JSON.stringify(q.query)).toContain('"license.raw":["CC-BY"]');
  });

  it('parsePage returns next cursor only for full pages', () => {
    const page = (n: number): EsResponse => ({
      hits: { total: { value: 42 }, hits: hits.slice(0, n).map((h, i) => ({ ...h, sort: [i, 'p'] })) },
    });
    const full = parsePage(page(3), 3);
    expect(full.total).toBe(42);
    expect(full.records).toHaveLength(3);
    expect(full.next).toEqual([2, 'p']);
    expect(parsePage(page(2), 3).next).toBeUndefined();
  });
});

describe('sourceUrl', () => {
  it('links to the per-asset page', () => {
    expect(sourceUrl({ id: 'kbharkiv-247231', pool: 'kbharkiv' })).toBe('https://kbhbilleder.dk/kbharkiv/247231');
    expect(sourceUrl({ id: 'danmarkpåfilm-12', pool: 'danmarkpåfilm' })).toBe(
      'https://kbhbilleder.dk/danmarkp%C3%A5film/12',
    );
  });
});

describe('full-resolution version', () => {
  it('is recorded for free photos with an unwatermarked large version', () => {
    const free = hits.map(normalizeHit).find((r) => r?.image.full)!;
    expect(free.image.large).toMatch(/^(huge|preview)$/);
    expect(fullUrl(free.image)).toMatch(/\/file_version\/name\/full$/);
    expect(free.image.full!.w).toBeGreaterThan(0);
  });

  it('is never recorded for watermarked photos, even if the source lists one', () => {
    const fi = { ...protectedHit._source.frontside_images, full: { url: IMG + 'full', width: 5000, height: 4000 } };
    const r = normalizeHit({ ...protectedHit, _source: { ...protectedHit._source, frontside_images: fi } })!;
    expect(r.image.full).toBeUndefined();
  });

  it('ignores a full version belonging to another file', () => {
    const free = hits.find((h) => h._source.frontside_images?.full)!;
    const fi = { ...free._source.frontside_images, full: { url: IMG + 'full', width: 5000, height: 4000 } };
    expect(normalizeHit({ ...free, _source: { ...free._source, frontside_images: fi } })!.image.full).toBeUndefined();
  });

  it('falls back to width_px/height_px when the full version has no size', () => {
    const free = hits.find((h) => h._source.frontside_images?.full)!;
    const fi = { ...free._source.frontside_images, full: { url: free._source.frontside_images!.full!.url } };
    const src = { ...free._source, frontside_images: fi, width_px: 5760, height_px: 3840 };
    expect(normalizeHit({ ...free, _source: src })!.image.full).toEqual({ w: 5760, h: 3840 });
    const noSize = { ...src, width_px: undefined, height_px: undefined };
    expect(normalizeHit({ ...free, _source: noSize })!.image.full).toBeUndefined();
  });
});

describe('validateRecord', () => {
  it('rejects bad shapes and strips unknown keys', () => {
    const good = normalizeHit(protectedHit)!;
    expect(validateRecord(null)).toBeNull();
    expect(validateRecord({ ...good, id: 'other-1' })).toBeNull();
    expect(validateRecord({ ...good, image: { ...good.image, key: '../../evil' } })).toBeNull();
    expect(validateRecord({ ...good, image: { ...good.image, large: 'full' } })).toBeNull();
    // A full version is only valid alongside an unwatermarked large version.
    expect(validateRecord({ ...good, image: { ...good.image, full: { w: 10, h: 10 } } })).toBeNull();
    const free = { ...good, image: { ...good.image, large: 'huge' } };
    expect(validateRecord({ ...free, image: { ...free.image, full: { w: 10, h: -1 } } })).toBeNull();
    const ok = validateRecord({ ...free, image: { ...free.image, full: { w: 10, h: 20, x: 1 } } })!;
    expect(ok.image.full).toEqual({ w: 10, h: 20 });
    const extra = validateRecord({ ...good, evil: '<script>', lat: 'x' }) as unknown as Record<string, unknown>;
    expect(extra.evil).toBeUndefined();
    expect(extra.lat).toBeUndefined();
  });
});
