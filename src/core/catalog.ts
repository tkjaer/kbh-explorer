import KDBush from 'kdbush';
import type { CatalogMeta, PhotoRecord } from '../data/types.ts';

export type Counted = [value: string, count: number][];

/** In-memory catalog with lookup tables and a spatial index. Records are addressed by array index. */
export class Catalog {
  readonly records: PhotoRecord[];
  readonly meta: CatalogMeta;
  readonly byId = new Map<string, number>();
  /** kdbush over geolocated records; item i refers to record index geoIds[i]. */
  readonly geoIndex: KDBush | null;
  readonly geoIds: Int32Array;
  /** Some record carries full-resolution info (false for catalogs imported before it was recorded). */
  readonly hasFullInfo: boolean;
  private hay: (string | undefined)[];
  private _facets?: { districts: Counted; creators: Counted; licenses: Counted };

  constructor(records: PhotoRecord[], meta: CatalogMeta) {
    this.records = internStrings(records);
    this.meta = meta;
    this.hay = new Array(records.length);
    const geo: number[] = [];
    let hasFull = false;
    records.forEach((r, i) => {
      this.byId.set(r.id, i);
      if (r.image.full) hasFull = true;
      if (r.lat !== undefined && r.lon !== undefined) geo.push(i);
    });
    this.hasFullInfo = hasFull;
    this.geoIds = Int32Array.from(geo);
    if (geo.length) {
      const index = new KDBush(geo.length);
      for (const i of geo) index.add(records[i].lon!, records[i].lat!);
      index.finish();
      this.geoIndex = index;
    } else this.geoIndex = null;
  }

  get size(): number {
    return this.records.length;
  }

  /** Lower-cased text used for free-text search (built lazily). */
  haystack(i: number): string {
    let h = this.hay[i];
    if (h === undefined) {
      const r = this.records[i];
      h = [r.title, r.desc, r.street, r.place, r.district, r.tags.join(' '), r.creators.map((c) => c.name).join(' ')]
        .filter(Boolean)
        .join(' \u0001 ')
        .toLowerCase();
      this.hay[i] = h;
    }
    return h;
  }

  get facets() {
    if (!this._facets) {
      const d = new Map<string, number>();
      const c = new Map<string, number>();
      const l = new Map<string, number>();
      const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
      for (const r of this.records) {
        if (r.district) inc(d, r.district);
        for (const cr of r.creators) inc(c, cr.name);
        inc(l, r.license);
      }
      const sorted = (m: Map<string, number>): Counted =>
        [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      this._facets = { districts: sorted(d), creators: sorted(c), licenses: sorted(l) };
    }
    return this._facets;
  }
}

/** Deduplicates repeated short strings so 176k records don't hold 176k copies of "Københavns Museum". */
function internStrings(records: PhotoRecord[]): PhotoRecord[] {
  const pool = new Map<string, string>();
  const i = (s: string) => {
    const hit = pool.get(s);
    if (hit !== undefined) return hit;
    pool.set(s, s);
    return s;
  };
  for (const r of records) {
    r.pool = i(r.pool);
    r.institution = i(r.institution);
    r.license = i(r.license);
    if (r.material) r.material = i(r.material);
    if (r.district) r.district = i(r.district);
    if (r.street) r.street = i(r.street);
    if (r.place) r.place = i(r.place);
    if (r.copyright) r.copyright = i(r.copyright);
    r.image.large = i(r.image.large);
    for (const c of r.creators) {
      c.name = i(c.name);
      if (c.role) c.role = i(c.role);
    }
    for (let t = 0; t < r.tags.length; t++) r.tags[t] = i(r.tags[t]);
  }
  return records;
}
