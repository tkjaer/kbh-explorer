import { isValidImage } from './kbhAdapter.ts';
import type { CatalogFile, CatalogMeta, Creator, PhotoRecord } from './types.ts';

const str = (v: unknown, max = 2000): string | undefined =>
  typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined;
const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;

/**
 * Validates and copies an untrusted record (from postMessage or a file). Unknown keys are dropped,
 * so nothing unexpected reaches the UI. Returns null for unusable input.
 */
export function validateRecord(input: unknown): PhotoRecord | null {
  if (!input || typeof input !== 'object') return null;
  const r = input as Record<string, unknown>;
  const id = str(r.id, 100);
  const pool = str(r.pool, 50);
  if (!id || !pool || !id.startsWith(pool + '-') || !isValidImage(r.image)) return null;
  const img = r.image as PhotoRecord['image'];
  const out: PhotoRecord = {
    id,
    pool,
    institution: str(r.institution, 200) ?? pool,
    title: str(r.title, 500) ?? '',
    creators: Array.isArray(r.creators)
      ? r.creators
          .slice(0, 20)
          .map((c): Creator | null => {
            const name = str((c as Creator)?.name, 300);
            if (!name) return null;
            const role = str((c as Creator)?.role, 100);
            return role ? { name, role } : { name };
          })
          .filter((c): c is Creator => !!c)
      : [],
    license: typeof r.license === 'string' ? r.license.slice(0, 100) : '',
    tags: Array.isArray(r.tags)
      ? r.tags
          .filter((t) => typeof t === 'string')
          .slice(0, 50)
          .map((t) => (t as string).slice(0, 200))
      : [],
    image: {
      key: img.key,
      large: img.large,
      w: img.w,
      h: img.h,
      ...(img.full ? { full: { w: img.full.w, h: img.full.h } } : {}),
    },
  };
  const lat = num(r.lat, -90, 90);
  const lon = num(r.lon, -180, 180);
  if (lat !== undefined && lon !== undefined) {
    out.lat = lat;
    out.lon = lon;
    if (r.approx === true) out.approx = true;
    const heading = num(r.heading, 0, 360);
    if (heading !== undefined) out.heading = heading;
  }
  const year = num(r.year, -20000, 3000);
  if (year !== undefined) {
    out.year = year;
    const yearTo = num(r.yearTo, year, 3000);
    if (yearTo !== undefined) out.yearTo = yearTo;
    const month = num(r.month, 1, 12);
    if (month !== undefined) out.month = month;
    const day = num(r.day, 1, 31);
    if (day !== undefined) out.day = day;
    if (r.estimated === true) out.estimated = true;
  }
  for (const k of ['desc', 'copyright', 'material', 'district', 'street', 'place', 'modified'] as const) {
    const v = str(r[k], k === 'desc' ? 2000 : 300);
    if (v) out[k] = v;
  }
  return out;
}

export function validateRecords(input: unknown): { records: PhotoRecord[]; rejected: number } {
  const records: PhotoRecord[] = [];
  let rejected = 0;
  if (!Array.isArray(input)) return { records, rejected: 0 };
  const ids = new Set<string>();
  for (const item of input) {
    const r = validateRecord(item);
    if (r && !ids.has(r.id)) {
      ids.add(r.id);
      records.push(r);
    } else rejected++;
  }
  return { records, rejected };
}

export function validateMeta(input: unknown, count: number): CatalogMeta {
  const m = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    source: str(m.source, 100) ?? 'unknown',
    fetchedAt: str(m.fetchedAt, 40) ?? new Date().toISOString(),
    count,
    sourceTotal: num(m.sourceTotal, 0, 1e8),
    maxModified: str(m.maxModified, 40),
  };
}

export function parseCatalogFile(input: unknown): { file: CatalogFile; rejected: number } {
  const f = input as Partial<CatalogFile> | null;
  if (!f || f.format !== 'kbh-explorer-catalog' || f.version !== 1) {
    throw new Error('Not a kbh-explorer catalog file (expected format "kbh-explorer-catalog", version 1).');
  }
  const { records, rejected } = validateRecords(f.records);
  return {
    file: { format: 'kbh-explorer-catalog', version: 1, meta: validateMeta(f.meta, records.length), records },
    rejected,
  };
}
