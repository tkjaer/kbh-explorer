import { describe, expect, it, vi } from 'vitest';
import type { PhotoRecord } from '../data/types.ts';
import { Catalog } from './catalog.ts';
import { creditLine, formatDate } from './credit.ts';
import {
  applyFilters,
  decadeHistogram,
  defaultFilters,
  sortIndices,
  YEAR_MAX,
  YEAR_MIN,
  type Filters,
} from './filter.ts';
import { FREE_LICENSES, availability, licenseCategory, licenseKind } from './license.ts';
import { DwellTracker, visibleFraction } from './seenTracker.ts';
import { nearest } from './spatial.ts';
import { decodeViewState, defaultViewState, encodeViewState, parseRoute } from './urlState.ts';

const img = { key: '00000000-0000-0000-0000-000000000000/file/id/1', large: 'huge', w: 500, h: 400 };
let n = 0;
const rec = (p: Partial<PhotoRecord>): PhotoRecord => ({
  id: `kbharkiv-${++n}`,
  pool: 'kbharkiv',
  institution: 'Københavns Stadsarkiv',
  title: 'Photo',
  creators: [],
  license: 'CC-BY',
  tags: [],
  image: { ...img },
  ...p,
});

function fixture() {
  n = 0;
  const records = [
    rec({ title: 'Rådhuspladsen', year: 1900, lat: 55.6759, lon: 12.5691, district: 'Indre By', tags: ['Sporvogn'] }),
    rec({
      title: 'Nyhavn',
      year: 1950,
      lat: 55.6798,
      lon: 12.5907,
      district: 'Indre By',
      license: 'Beskyttet af ophavsret',
    }),
    rec({ title: 'Valby Langgade', year: 1925, yearTo: 1935, lat: 55.665, lon: 12.5, district: 'Valby' }),
    rec({ title: 'Undated interior', creators: [{ name: 'Peter Elfelt (1866 - 1931)', role: 'Fotograf' }] }),
    rec({ title: 'Old map', year: 1700, lat: 55.68, lon: 12.57 }),
  ];
  const cat = new Catalog(records, { source: 'test', fetchedAt: '', count: records.length });
  const flags = { seen: new Uint8Array(cat.size), starred: new Uint8Array(cat.size) };
  return { cat, flags };
}
const f = (p: Partial<Filters>): Filters => ({ ...defaultFilters(), ...p });
const ids = (cat: Catalog, idx: Int32Array) => [...idx].map((i) => cat.records[i].title);

describe('applyFilters', () => {
  it('returns everything with default filters', () => {
    const { cat, flags } = fixture();
    expect(applyFilters(cat, defaultFilters(), flags)).toHaveLength(5);
  });

  it('filters by area, district, license and text', () => {
    const { cat, flags } = fixture();
    expect(ids(cat, applyFilters(cat, f({ area: [12.55, 55.67, 12.6, 55.685] }), flags))).toEqual([
      'Rådhuspladsen',
      'Nyhavn',
      'Old map',
    ]);
    expect(ids(cat, applyFilters(cat, f({ district: 'Valby' }), flags))).toEqual(['Valby Langgade']);
    expect(applyFilters(cat, f({ licenses: FREE_LICENSES }), flags)).toHaveLength(4);
    expect(ids(cat, applyFilters(cat, f({ q: 'sporvogn RÅDHUS' }), flags))).toEqual(['Rådhuspladsen']);
    expect(ids(cat, applyFilters(cat, f({ creator: 'elfelt' }), flags))).toEqual(['Undated interior']);
  });

  it('filters year ranges with overlap and open-ended domain edges', () => {
    const { cat, flags } = fixture();
    expect(ids(cat, applyFilters(cat, f({ years: [1930, 1960] }), flags))).toEqual(['Nyhavn', 'Valby Langgade']);
    expect(ids(cat, applyFilters(cat, f({ years: [YEAR_MIN, 1910] }), flags))).toEqual(['Rådhuspladsen', 'Old map']);
    expect(applyFilters(cat, f({ years: [1940, YEAR_MAX] }), flags)).toHaveLength(1);
    expect(applyFilters(cat, f({ years: [1900, 1950] }), flags, { ignoreYears: true })).toHaveLength(5);
  });

  it('filters unseen and starred', () => {
    const { cat, flags } = fixture();
    flags.seen[0] = 1;
    flags.starred[2] = 1;
    expect(applyFilters(cat, f({ unseen: true }), flags)).toHaveLength(4);
    expect(ids(cat, applyFilters(cat, f({ starred: true }), flags))).toEqual(['Valby Langgade']);
  });

  it('is fast on a 176k-record catalog', () => {
    const records: PhotoRecord[] = [];
    for (let i = 0; i < 176_000; i++) {
      records.push(
        rec({
          title: `Gade ${i % 997}`,
          desc: 'En gade med sporvogn og mennesker på fortovet foran butikkerne',
          tags: ['Sporvogn', 'Fortov', 'Butik', `Tag${i % 50}`],
          year: 1880 + (i % 140),
          lat: 55.6 + (i % 1000) / 5000,
          lon: 12.5 + (i % 777) / 5000,
          district: i % 3 ? 'Indre By' : 'Valby',
        }),
      );
    }
    const cat = new Catalog(records, { source: 'test', fetchedAt: '', count: records.length });
    const flags = { seen: new Uint8Array(cat.size), starred: new Uint8Array(cat.size) };
    applyFilters(cat, f({ q: 'warmup' }), flags); // builds haystacks
    const t0 = performance.now();
    const res = applyFilters(
      cat,
      f({ q: 'sporvogn gade 12', years: [1900, 1950], area: [12.5, 55.6, 12.6, 55.7] }),
      flags,
    );
    const sorted = sortIndices(cat, res, { mode: 'dist', seed: 1, center: [12.55, 55.65] });
    const dt = performance.now() - t0;
    expect(sorted.length).toBeGreaterThan(0);
    expect(dt).toBeLessThan(250);
  });
});

describe('sortIndices', () => {
  it('sorts by year (undated last), descending, distance and seeded random', () => {
    const { cat, flags } = fixture();
    const all = applyFilters(cat, defaultFilters(), flags);
    expect(ids(cat, sortIndices(cat, all, { mode: 'year', seed: 1, center: null }))).toEqual([
      'Old map',
      'Rådhuspladsen',
      'Valby Langgade',
      'Nyhavn',
      'Undated interior',
    ]);
    expect(ids(cat, sortIndices(cat, all, { mode: 'year-desc', seed: 1, center: null }))[0]).toBe('Nyhavn');
    const byDist = ids(cat, sortIndices(cat, all, { mode: 'dist', seed: 1, center: [12.5907, 55.6798] }));
    expect(byDist[0]).toBe('Nyhavn');
    expect(byDist.at(-1)).toBe('Undated interior');
    const r1 = sortIndices(cat, all, { mode: 'random', seed: 7, center: null });
    expect(sortIndices(cat, all, { mode: 'random', seed: 7, center: null })).toEqual(r1);
    expect([...r1].sort()).toEqual([...all].sort());
  });
});

describe('decadeHistogram', () => {
  it('buckets by decade and clamps outliers into edge buckets', () => {
    const { cat, flags } = fixture();
    const h = decadeHistogram(cat, applyFilters(cat, defaultFilters(), flags));
    expect(h[0]).toEqual({ decade: YEAR_MIN, count: 1 });
    expect(h.find((b) => b.decade === 1920)!.count).toBe(1);
    expect(h.reduce((s, b) => s + b.count, 0)).toBe(4);
  });
});

describe('nearest', () => {
  it('finds the nearest record that passes the predicate', () => {
    const { cat } = fixture();
    expect(cat.records[nearest(cat, 12.5907, 55.6798, () => true)].title).toBe('Nyhavn');
    expect(cat.records[nearest(cat, 12.5907, 55.6798, (i) => cat.records[i].title !== 'Nyhavn')].title).toBe('Old map');
    expect(nearest(cat, 12.5, 55.6, () => false)).toBe(-1);
  });
});

describe('url state', () => {
  it('round-trips a full view state', () => {
    const v = defaultViewState();
    v.map = { lat: 55.67612, lon: 12.56831, zoom: 14.5 };
    v.filters = {
      area: [12.5, 55.6, 12.6, 55.7],
      years: [1900, 1950],
      q: 'sporvogn & co',
      creator: 'Elfelt',
      district: 'Indre By',
      licenses: ['CC-BY', 'Ingen kendte rettigheder'],
      unseen: true,
      starred: false,
    };
    v.sort = 'random';
    v.seed = 42;
    v.photo = 'kbharkiv-247231';
    const hash = encodeViewState(v);
    expect(decodeViewState(hash)).toEqual(v);
    expect(parseRoute(hash)).toBe('explore');
  });

  it('defaults to an empty hash and ignores garbage', () => {
    expect(encodeViewState(defaultViewState())).toBe('#/');
    expect(decodeViewState('#/?map=x,y&y=2000-1900&sort=evil&seed=-3&area=1,1,0,0')).toEqual(defaultViewState());
    expect(parseRoute('#/import')).toBe('import');
    expect(parseRoute('#/receive?x=1')).toBe('receive');
    expect(parseRoute('')).toBe('explore');
  });

  it('keeps the distance reference point', () => {
    const v = { ...defaultViewState(), sort: 'dist' as const, near: [12.5, 55.6] as [number, number] };
    expect(decodeViewState(encodeViewState(v)).near).toEqual([12.5, 55.6]);
  });
});

describe('credit', () => {
  it('formats dates', () => {
    expect(formatDate({ year: 1953, month: 4, day: 14 })).toBe('14. april 1953');
    expect(formatDate({ year: 1912, month: 8 })).toBe('august 1912');
    expect(formatDate({ year: 1902, yearTo: 1917, estimated: true })).toBe('ca. 1902–1917');
    expect(formatDate({})).toBe('');
  });

  it('builds credit lines per kbhbilleder.dk guidance', () => {
    const base = rec({ title: 'Vesterbrogade 45', year: 1910, institution: 'Københavns Museum' });
    expect(
      creditLine({
        ...base,
        license: 'Ikke beskyttet af ophavsret - Public Domain',
        creators: [{ name: 'Peter Elfelt', role: 'Fotograf' }],
      }),
    ).toBe('Vesterbrogade 45, 1910. Fotograf: Peter Elfelt, Københavns Museum');
    expect(
      creditLine({
        ...base,
        year: 1987,
        license: 'Beskyttet af ophavsret',
        copyright: 'VISDA',
        creators: [{ name: 'Jens Jensen', role: 'Fotograf' }],
      }),
    ).toBe('Vesterbrogade 45, 1987. Fotograf: © Jens Jensen/VISDA. Københavns Museum');
    expect(creditLine({ ...base, creators: [{ name: 'Ukendt', role: 'Fotograf' }] })).toBe(
      'Vesterbrogade 45, 1910. Fotograf ukendt, Københavns Museum',
    );
  });

  it('classifies licenses', () => {
    expect(licenseKind('CC-BY')).toBe('free');
    expect(licenseKind('CC-BY-NC-SA')).toBe('cc-nc');
    expect(licenseKind('Beskyttet af ophavsret')).toBe('protected');
    expect(licenseKind('')).toBe('unknown');
  });

  it.each([
    ['Ikke beskyttet af ophavsret - Public Domain', 'public-domain'],
    ['Ingen kendte rettigheder', 'no-known-rights'],
    ['CC-BY', 'cc-by'],
    ['CC-BY-NC-SA', 'cc-by-nc'],
    ['CC-BY-NC-ND', 'cc-by-nc'],
    ['Beskyttet af ophavsret', 'protected'],
    ['', 'unknown'],
    ['CC-BYX', 'unknown'],
    ['Something else', 'unknown'],
  ])('licenseCategory(%j) = %s', (license, cat) => {
    expect(licenseCategory(license)).toBe(cat);
  });
});

describe('availability', () => {
  const full = { w: 5760, h: 3840 };
  const ok = { fullAllowed: true, catalogHasFull: true };
  const rec = (license: string, f?: { w: number; h: number }) => ({ license, image: { full: f } });

  it.each(['Ikke beskyttet af ophavsret - Public Domain', 'Ingen kendte rettigheder', 'CC-BY'])(
    'offers a full-resolution download for %j',
    (license) => {
      expect(availability(rec(license, full), ok)).toEqual({
        kind: 'download',
        size: full,
        nonCommercial: false,
        reduced: false,
        reimport: false,
      });
    },
  );

  it.each(['CC-BY-NC-SA', 'CC-BY-NC-ND'])('flags the non-commercial condition for %j', (license) => {
    expect(availability(rec(license, full), ok)).toMatchObject({ kind: 'download', nonCommercial: true });
  });

  it('points protected photos to ordering, even if the record claims a full version', () => {
    expect(availability(rec('Beskyttet af ophavsret'), ok)).toEqual({ kind: 'order' });
    expect(availability(rec('Beskyttet af ophavsret', full), ok)).toEqual({ kind: 'order' });
  });

  it('claims nothing when no licence is given', () => {
    expect(availability(rec('', full), ok)).toEqual({ kind: 'unknown' });
  });

  it('notes a reduced view when the full version is over the decode cap', () => {
    expect(availability(rec('CC-BY', full), { ...ok, fullAllowed: false })).toMatchObject({
      reduced: true,
      reimport: false,
      size: full,
    });
  });

  it('suggests re-importing only when the whole catalog lacks full-resolution info', () => {
    expect(availability(rec('CC-BY'), { fullAllowed: true, catalogHasFull: false })).toMatchObject({
      kind: 'download',
      size: undefined,
      reduced: true,
      reimport: true,
    });
    // A current catalog where this photo simply has no full version: no re-import nagging, no size claim.
    expect(availability(rec('CC-BY'), ok)).toMatchObject({ size: undefined, reduced: false, reimport: false });
  });
});

describe('DwellTracker', () => {
  it('marks seen only after continuous visibility for the dwell time', () => {
    vi.useFakeTimers();
    const seen: string[] = [];
    const t = new DwellTracker((id) => seen.push(id), 1500, 0.6);
    t.update('a', 0.7);
    vi.advanceTimersByTime(1000);
    t.update('a', 0.3); // scrolled away: reset
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([]);
    t.update('a', 0.9);
    t.update('a', 1); // still visible: no restart
    vi.advanceTimersByTime(1499);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(['a']);
    t.update('b', 0.8);
    t.clear();
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual(['a']);
    vi.useRealTimers();
  });

  it('computes visibility relative to the viewport for tall elements', () => {
    expect(visibleFraction(300, 1000, 500)).toBeCloseTo(0.6);
    expect(visibleFraction(50, 100, 800)).toBeCloseTo(0.5);
    expect(visibleFraction(0, 0, 800)).toBe(0);
  });
});
