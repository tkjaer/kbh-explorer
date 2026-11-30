import { around } from 'geokdbush';
import type { Catalog } from './catalog.ts';

/** Nearest geolocated record to [lon, lat] that satisfies `accept(recordIndex)`, or -1. */
export function nearest(cat: Catalog, lon: number, lat: number, accept: (i: number) => boolean): number {
  if (!cat.geoIndex) return -1;
  const ids = cat.geoIds;
  const res = around(cat.geoIndex, lon, lat, 1, Infinity, (k) => accept(ids[k]));
  return res.length ? ids[res[0]] : -1;
}
