/**
 * Adapter for kbhbilleder.dk's Elasticsearch proxy (`POST https://kbhbilleder.dk/api/_search`).
 * This is the only module that knows the source format. Swap it out if an official dump/API appears.
 */
import type { CatalogMeta, Creator, PhotoImage, PhotoRecord } from './types.ts';

export const SOURCE_ORIGIN = 'https://kbhbilleder.dk';
export const SOURCE_NAME = 'kbhbilleder.dk';
export const SEARCH_PATH = '/api/_search';
const IMAGE_BASE = 'https://fylr.kbhbilleder.dk/api/v1/objects/uuid/';
const IMAGE_KEY_RE = /^[0-9a-f-]{36}\/file\/id\/\d+$/;
const IMAGE_VERSIONS = ['huge_watermark', 'huge', 'preview_watermark', 'preview', 'api_500px'] as const;
const THUMB_VERSION = 'api_500px';
/** Full-resolution JPEG (fylr converts TIFF masters on the fly). Only served for free-licensed photos. */
const FULL_VERSION = 'full';
/** Unwatermarked versions: if the large version is one of these, the photo is free to use. */
const FREE_VERSIONS = new Set(['huge', 'preview']);

export const MAX_DESC = 300;
export const MAX_TAGS = 20;
export const PAGE_SIZE = 5000;

/** Fields we request; everything else is dropped server-side. */
export const SOURCE_FIELDS = [
  'id',
  'pool',
  'pool_name',
  'latitude',
  'longitude',
  'location_is_approximate',
  'heading',
  'short_title',
  'description',
  'creation_time',
  'creation_time_from',
  'creation_time_to',
  'creation_time_estimated',
  'creator',
  'creator_with_types',
  'license',
  'copyright',
  'original_material',
  'file_format',
  'district',
  'street_name',
  'place',
  'tags',
  'width_px',
  'height_px',
  'frontside_images.thumbnail',
  'frontside_images.full',
  'frontside_images.medium',
  'frontside_images.medium_watermarked',
  'frontside_images.large',
  'frontside_images.large_watermarked',
  'last_modified',
];

const EXCLUDED_MATERIALS = new Set(['Film', 'Lyd']);
const EXCLUDED_FORMATS = new Set(['mp3', 'mp4', 'mov', 'wav']);

interface EsImage {
  url?: string;
  width?: number;
  height?: number;
}
interface EsDate {
  year?: number | string;
  month?: number | string;
  day?: number | string;
  timestamp?: string;
}
export interface EsSource {
  id?: number;
  pool?: string;
  pool_name?: string;
  latitude?: number | null;
  longitude?: number | null;
  location_is_approximate?: boolean;
  heading?: number | null;
  short_title?: string;
  description?: string;
  creation_time?: EsDate | null;
  creation_time_from?: EsDate | null;
  creation_time_to?: EsDate | null;
  creation_time_estimated?: boolean;
  creator?: string[] | string;
  creator_with_types?: Record<string, string[]>;
  license?: string;
  copyright?: string;
  original_material?: string;
  file_format?: string;
  district?: string;
  street_name?: string;
  place?: string;
  tags?: string[];
  frontside_images?: Record<string, EsImage | undefined>;
  /** Pixel size of the master file; used when the `full` version lacks its own size. */
  width_px?: number;
  height_px?: number;
  last_modified?: EsDate;
}
export interface EsHit {
  _index?: string;
  _id: string;
  _source: EsSource;
  sort?: unknown[];
}
export interface EsResponse {
  hits?: { total?: { value: number } | number; hits?: EsHit[] };
}

export interface QueryOptions {
  searchAfter?: unknown[];
  size?: number;
  /** Restrict to these license values (used by the dev fixture script). */
  licenses?: string[];
  pool?: string;
}

/** Builds one page request. Stable sort on (id, pool) so search_after pagination never skips ties. */
export function buildPageQuery(opts: QueryOptions = {}): Record<string, unknown> {
  const filter: unknown[] = [{ exists: { field: 'fylr_object_id' } }];
  if (opts.licenses?.length) filter.push({ terms: { 'license.raw': opts.licenses } });
  if (opts.pool) filter.push({ term: { 'pool.raw': opts.pool } });
  const body: Record<string, unknown> = {
    size: opts.size ?? PAGE_SIZE,
    _source: SOURCE_FIELDS,
    track_total_hits: true,
    query: { bool: { filter } },
    sort: [{ id: { order: 'asc', unmapped_type: 'long' } }, { 'pool.raw': { order: 'asc' } }],
  };
  if (opts.searchAfter) body.search_after = opts.searchAfter;
  return body;
}

export interface ParsedPage {
  records: PhotoRecord[];
  hitCount: number;
  total: number;
  /** Pass to the next `buildPageQuery` call; undefined when this was the last page. */
  next?: unknown[];
}

export function parsePage(json: EsResponse, requestedSize = PAGE_SIZE): ParsedPage {
  const hits = json.hits?.hits ?? [];
  const t = json.hits?.total;
  const total = typeof t === 'number' ? t : (t?.value ?? 0);
  const records: PhotoRecord[] = [];
  for (const h of hits) {
    const r = normalizeHit(h);
    if (r) records.push(r);
  }
  const last = hits[hits.length - 1];
  return { records, hitCount: hits.length, total, next: hits.length >= requestedSize ? last?.sort : undefined };
}

const toInt = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
};
const clean = (s: unknown): string | undefined => {
  if (typeof s !== 'string') return undefined;
  const t = s.replace(/\s+/g, ' ').trim();
  return t || undefined;
};
function trimText(s: string | undefined, max: number): string | undefined {
  if (!s || s.length <= max) return s;
  const cut = s.lastIndexOf(' ', max - 1);
  return s.slice(0, cut > max * 0.6 ? cut : max - 1) + '…';
}

function imageKey(url: string | undefined): { key: string; version: string } | undefined {
  if (!url?.startsWith(IMAGE_BASE)) return undefined;
  const m = /^(.+)\/file_version\/name\/([a-z0-9_]+)$/.exec(url.slice(IMAGE_BASE.length));
  if (!m || !IMAGE_KEY_RE.test(m[1])) return undefined;
  return { key: m[1], version: m[2] };
}

const isPositiveInt = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

function normalizeImage(s: EsSource): PhotoImage | undefined {
  const fi = s.frontside_images;
  if (!fi) return undefined;
  const thumb = fi.thumbnail;
  const t = imageKey(thumb?.url);
  if (!t || !thumb?.width || !thumb?.height) return undefined;
  for (const name of ['large_watermarked', 'large', 'medium_watermarked', 'medium'] as const) {
    const k = imageKey(fi[name]?.url);
    if (k && k.key === t.key && (IMAGE_VERSIONS as readonly string[]).includes(k.version)) {
      const img: PhotoImage = { key: t.key, large: k.version, w: thumb.width, h: thumb.height };
      const f = imageKey(fi.full?.url);
      const hasSize = isPositiveInt(fi.full?.width) && isPositiveInt(fi.full?.height);
      const fw = hasSize ? fi.full?.width : s.width_px;
      const fh = hasSize ? fi.full?.height : s.height_px;
      if (FREE_VERSIONS.has(k.version) && f?.key === t.key && f.version === FULL_VERSION) {
        if (isPositiveInt(fw) && isPositiveInt(fh)) img.full = { w: fw, h: fh };
      }
      return img;
    }
  }
  return { key: t.key, large: THUMB_VERSION, w: thumb.width, h: thumb.height };
}

function normalizeCreators(s: EsSource): Creator[] {
  const out: Creator[] = [];
  const seen = new Set<string>();
  for (const [role, names] of Object.entries(s.creator_with_types ?? {})) {
    for (const n of names ?? []) {
      const name = clean(n);
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push({ name, role });
      }
    }
  }
  const plain = Array.isArray(s.creator) ? s.creator : s.creator ? [s.creator] : [];
  for (const n of plain) {
    const name = clean(n);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push({ name });
    }
  }
  return out;
}

/** Converts one ES hit into a PhotoRecord, or null if it isn't a usable photo. */
export function normalizeHit(hit: EsHit): PhotoRecord | null {
  const s = hit?._source;
  if (!s || typeof s.id !== 'number' || typeof s.pool !== 'string' || !s.pool) return null;
  if (s.original_material && EXCLUDED_MATERIALS.has(s.original_material)) return null;
  if (s.file_format && EXCLUDED_FORMATS.has(s.file_format.toLowerCase())) return null;
  const image = normalizeImage(s);
  if (!image) return null;

  const rec: PhotoRecord = {
    id: `${s.pool}-${s.id}`,
    pool: s.pool,
    institution: clean(s.pool_name) ?? s.pool,
    title: clean(s.short_title) ?? 'Uden titel',
    creators: normalizeCreators(s),
    license: clean(s.license) ?? '',
    tags: [...new Set((s.tags ?? []).map(clean).filter((t): t is string => !!t))].slice(0, MAX_TAGS),
    image,
  };

  const lat = s.latitude,
    lon = s.longitude;
  if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) {
    if (Math.abs(lat) > 0.01 || Math.abs(lon) > 0.01) {
      rec.lat = Math.round(lat * 1e6) / 1e6;
      rec.lon = Math.round(lon * 1e6) / 1e6;
      if (s.location_is_approximate) rec.approx = true;
      if (typeof s.heading === 'number' && Number.isFinite(s.heading)) rec.heading = Math.round(s.heading) % 360;
    }
  }

  const ct = s.creation_time;
  const year = toInt(ct?.year) ?? toInt(s.creation_time_from?.year);
  if (year !== undefined) {
    rec.year = year;
    const yearTo = toInt(s.creation_time_to?.year);
    if (!ct?.year && yearTo !== undefined && yearTo > year) rec.yearTo = yearTo;
    if (ct?.year) {
      const month = toInt(ct.month);
      const day = toInt(ct.day);
      if (month) rec.month = month;
      if (month && day) rec.day = day;
    }
    if (s.creation_time_estimated) rec.estimated = true;
  }

  const desc = trimText(clean(s.description), MAX_DESC);
  if (desc && desc !== rec.title) rec.desc = desc;
  const optional = {
    copyright: clean(s.copyright),
    material: clean(s.original_material),
    district: clean(s.district),
    street: clean(s.street_name),
    place: clean(s.place),
    modified: clean(s.last_modified?.timestamp),
  };
  for (const [k, v] of Object.entries(optional)) if (v) (rec as unknown as Record<string, unknown>)[k] = v;
  return rec;
}

export function thumbUrl(img: PhotoImage): string {
  return `${IMAGE_BASE}${img.key}/file_version/name/${THUMB_VERSION}`;
}

export function largeUrl(img: PhotoImage): string {
  return `${IMAGE_BASE}${img.key}/file_version/name/${img.large}`;
}

/** Full-resolution JPEG, or null when the source doesn't offer one publicly. */
export function fullUrl(img: PhotoImage): string | null {
  return img.full ? `${IMAGE_BASE}${img.key}/file_version/name/${FULL_VERSION}` : null;
}

/** The archive's page for ordering higher-resolution copies of protected photos. */
export const ORDER_URL = `${SOURCE_ORIGIN}/bestil-billeder`;

/** Link to the photo's own page at the source. */
export function sourceUrl(rec: Pick<PhotoRecord, 'id' | 'pool'>): string {
  const n = rec.id.slice(rec.pool.length + 1);
  return `${SOURCE_ORIGIN}/${encodeURIComponent(rec.pool)}/${encodeURIComponent(n)}`;
}

export function isValidImage(img: unknown): img is PhotoImage {
  const i = img as PhotoImage;
  return (
    !!i &&
    typeof i.key === 'string' &&
    IMAGE_KEY_RE.test(i.key) &&
    (IMAGE_VERSIONS as readonly string[]).includes(i.large) &&
    Number.isFinite(i.w) &&
    Number.isFinite(i.h) &&
    i.w > 0 &&
    i.h > 0 &&
    (i.full === undefined ||
      (FREE_VERSIONS.has(i.large) && !!i.full && isPositiveInt(i.full.w) && isPositiveInt(i.full.h)))
  );
}

export function buildMeta(records: PhotoRecord[], sourceTotal?: number): CatalogMeta {
  let maxModified: string | undefined;
  for (const r of records) if (r.modified && (!maxModified || r.modified > maxModified)) maxModified = r.modified;
  return { source: SOURCE_NAME, fetchedAt: new Date().toISOString(), count: records.length, sourceTotal, maxModified };
}
