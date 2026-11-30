import type { Catalog } from './catalog.ts';

export type BBox = [west: number, south: number, east: number, north: number];
export type SortMode = 'year' | 'year-desc' | 'dist' | 'random';
export const SORT_MODES: SortMode[] = ['year', 'year-desc', 'dist', 'random'];

/** Year slider domain; a bound at the domain edge means "open-ended". */
export const YEAR_MIN = 1840;
export const YEAR_MAX = 2030;

export interface Filters {
  /** Only photos within this box (when "only this area" is on). */
  area: BBox | null;
  /** Inclusive year range; null = no year filter (undated photos included). */
  years: [number, number] | null;
  q: string;
  creator: string;
  district: string;
  /** Allowed license values; empty = all. */
  licenses: string[];
  unseen: boolean;
  starred: boolean;
}

export const defaultFilters = (): Filters => ({
  area: null,
  years: null,
  q: '',
  creator: '',
  district: '',
  licenses: [],
  unseen: false,
  starred: false,
});

export interface Flags {
  seen: Uint8Array;
  starred: Uint8Array;
}

export function tokenize(q: string): string[] {
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Returns catalog indices (in catalog order) matching the filters. */
export function applyFilters(cat: Catalog, f: Filters, flags: Flags, opts: { ignoreYears?: boolean } = {}): Int32Array {
  const out = new Int32Array(cat.size);
  let n = 0;
  const tokens = tokenize(f.q);
  const creator = f.creator.trim().toLowerCase();
  const lic = f.licenses.length ? new Set(f.licenses) : null;
  const years = opts.ignoreYears ? null : f.years;
  const lo = years && years[0] > YEAR_MIN ? years[0] : -Infinity;
  const hi = years && years[1] < YEAR_MAX ? years[1] : Infinity;
  const area = f.area;
  const recs = cat.records;
  outer: for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (f.unseen && flags.seen[i]) continue;
    if (f.starred && !flags.starred[i]) continue;
    if (lic && !lic.has(r.license)) continue;
    if (f.district && r.district !== f.district) continue;
    if (area) {
      if (r.lat === undefined || r.lon === undefined) continue;
      if (r.lon < area[0] || r.lat < area[1] || r.lon > area[2] || r.lat > area[3]) continue;
    }
    if (years) {
      if (r.year === undefined) continue;
      if (r.year > hi || (r.yearTo ?? r.year) < lo) continue;
    }
    if (creator) {
      let ok = false;
      for (const c of r.creators) if (c.name.toLowerCase().includes(creator)) ok = true;
      if (!ok) continue;
    }
    if (tokens.length) {
      const h = cat.haystack(i);
      for (const t of tokens) if (!h.includes(t)) continue outer;
    }
    out[n++] = i;
  }
  return out.slice(0, n);
}

function hash32(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

export interface SortOptions {
  mode: SortMode;
  seed: number;
  /** [lon, lat] for distance sort. */
  center: [number, number] | null;
}

/** Sorts indices in place-free fashion (returns a new array). Ties are broken by catalog order for stability. */
export function sortIndices(cat: Catalog, idx: Int32Array, o: SortOptions): Int32Array {
  const recs = cat.records;
  const key = new Float64Array(cat.size);
  if (o.mode === 'year' || o.mode === 'year-desc') {
    const sign = o.mode === 'year' ? 1 : -1;
    for (const i of idx) {
      const r = recs[i];
      key[i] = r.year === undefined ? Infinity : sign * (r.year * 400 + (r.month ?? 0) * 32 + (r.day ?? 0));
    }
  } else if (o.mode === 'dist') {
    const [clon, clat] = o.center ?? [12.568, 55.676];
    const kx = Math.cos((clat * Math.PI) / 180);
    for (const i of idx) {
      const r = recs[i];
      if (r.lat === undefined || r.lon === undefined) key[i] = Infinity;
      else {
        const dx = (r.lon - clon) * kx;
        const dy = r.lat - clat;
        key[i] = dx * dx + dy * dy;
      }
    }
  } else {
    for (const i of idx) key[i] = hash32(i ^ hash32(o.seed));
  }
  return idx.slice().sort((a, b) => key[a] - key[b] || a - b);
}

export interface DecadeBucket {
  decade: number;
  count: number;
}

/** Decade histogram over the slider domain; out-of-domain years are clamped into the edge buckets. */
export function decadeHistogram(cat: Catalog, idx: Int32Array): DecadeBucket[] {
  const n = Math.ceil((YEAR_MAX - YEAR_MIN) / 10);
  const counts = new Array(n).fill(0);
  for (const i of idx) {
    const y = cat.records[i].year;
    if (y === undefined) continue;
    counts[Math.min(n - 1, Math.max(0, Math.floor((y - YEAR_MIN) / 10)))]++;
  }
  return counts.map((count, k) => ({ decade: YEAR_MIN + k * 10, count }));
}
