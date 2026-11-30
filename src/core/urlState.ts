import { defaultFilters, SORT_MODES, YEAR_MAX, YEAR_MIN, type BBox, type Filters, type SortMode } from './filter.ts';

export type Route = 'explore' | 'import' | 'receive';

export interface MapView {
  lon: number;
  lat: number;
  zoom: number;
}

export interface ViewState {
  filters: Filters;
  sort: SortMode;
  seed: number;
  /** [lon, lat] reference point for distance sort. */
  near: [number, number] | null;
  map: MapView | null;
  photo: string | null;
}

export const defaultViewState = (): ViewState => ({
  filters: defaultFilters(),
  sort: 'year',
  seed: 1,
  near: null,
  map: null,
  photo: null,
});

const fx = (n: number, d: number) => String(Number(n.toFixed(d)));
const nums = (s: string | null, n: number): number[] | null => {
  if (!s) return null;
  const parts = s.split(',').map(Number);
  return parts.length === n && parts.every(Number.isFinite) ? parts : null;
};

export function encodeViewState(v: ViewState): string {
  const p = new URLSearchParams();
  const f = v.filters;
  if (v.map) p.set('map', [fx(v.map.lat, 5), fx(v.map.lon, 5), fx(v.map.zoom, 2)].join(','));
  if (f.area) p.set('area', f.area.map((n) => fx(n, 5)).join(','));
  if (f.years) p.set('y', `${f.years[0]}-${f.years[1]}`);
  if (f.q) p.set('q', f.q);
  if (f.creator) p.set('by', f.creator);
  if (f.district) p.set('d', f.district);
  if (f.licenses.length) p.set('lic', f.licenses.join('|'));
  if (f.unseen) p.set('unseen', '1');
  if (f.starred) p.set('star', '1');
  if (v.sort !== 'year') p.set('sort', v.sort);
  if (v.sort === 'random') p.set('seed', String(v.seed));
  if (v.sort === 'dist' && v.near) p.set('near', `${fx(v.near[1], 5)},${fx(v.near[0], 5)}`);
  if (v.photo) p.set('p', v.photo);
  const s = p.toString();
  return s ? `#/?${s}` : '#/';
}

export function parseRoute(hash: string): Route {
  const path = hash
    .replace(/^#/, '')
    .split('?')[0]
    .replace(/^\/+|\/+$/g, '');
  return path === 'import' ? 'import' : path === 'receive' ? 'receive' : 'explore';
}

export function decodeViewState(hash: string): ViewState {
  const v = defaultViewState();
  const q = hash.indexOf('?');
  if (q < 0) return v;
  const p = new URLSearchParams(hash.slice(q + 1));
  const f = v.filters;
  const map = nums(p.get('map'), 3);
  if (map && Math.abs(map[0]) <= 90 && Math.abs(map[1]) <= 180 && map[2] >= 0 && map[2] <= 22) {
    v.map = { lat: map[0], lon: map[1], zoom: map[2] };
  }
  const area = nums(p.get('area'), 4);
  if (area && area[0] < area[2] && area[1] < area[3]) f.area = area as BBox;
  const y = /^(-?\d+)-(-?\d+)$/.exec(p.get('y') ?? '');
  if (y) {
    const lo = Math.max(YEAR_MIN, Number(y[1]));
    const hi = Math.min(YEAR_MAX, Number(y[2]));
    if (lo <= hi && (lo > YEAR_MIN || hi < YEAR_MAX)) f.years = [lo, hi];
  }
  f.q = (p.get('q') ?? '').slice(0, 200);
  f.creator = (p.get('by') ?? '').slice(0, 200);
  f.district = (p.get('d') ?? '').slice(0, 100);
  f.licenses = (p.get('lic') ?? '').split('|').filter(Boolean).slice(0, 20);
  f.unseen = p.get('unseen') === '1';
  f.starred = p.get('star') === '1';
  const sort = p.get('sort') as SortMode | null;
  if (sort && SORT_MODES.includes(sort)) v.sort = sort;
  const seed = Number(p.get('seed'));
  if (Number.isInteger(seed) && seed > 0) v.seed = seed;
  const near = nums(p.get('near'), 2);
  if (near) v.near = [near[1], near[0]];
  v.photo = p.get('p')?.slice(0, 100) || null;
  return v;
}
