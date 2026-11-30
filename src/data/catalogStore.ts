import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CatalogMeta, PhotoRecord } from './types.ts';

const CHUNK = 5000;

interface CatalogDB extends DBSchema {
  chunks: { key: number; value: PhotoRecord[] };
  meta: { key: string; value: CatalogMeta };
}

let dbp: Promise<IDBPDatabase<CatalogDB>> | null = null;
const db = () =>
  (dbp ??= openDB<CatalogDB>('kbhx-catalog', 1, {
    upgrade(d) {
      d.createObjectStore('chunks');
      d.createObjectStore('meta');
    },
  }));

/** Replaces the cached catalog atomically (single transaction), so a failed import keeps the old one. */
export async function saveCatalog(records: PhotoRecord[], meta: CatalogMeta): Promise<void> {
  const tx = (await db()).transaction(['chunks', 'meta'], 'readwrite');
  const chunks = tx.objectStore('chunks');
  await chunks.clear();
  for (let i = 0, k = 0; i < records.length; i += CHUNK, k++) await chunks.put(records.slice(i, i + CHUNK), k);
  await tx.objectStore('meta').put(meta, 'catalog');
  await tx.done;
}

export async function loadCatalog(): Promise<{ records: PhotoRecord[]; meta: CatalogMeta } | null> {
  const d = await db();
  const meta = await d.get('meta', 'catalog');
  if (!meta) return null;
  const chunks = await d.getAll('chunks');
  return { records: chunks.flat(), meta };
}

export async function clearCatalog(): Promise<void> {
  const tx = (await db()).transaction(['chunks', 'meta'], 'readwrite');
  await Promise.all([tx.objectStore('chunks').clear(), tx.objectStore('meta').clear(), tx.done]);
}
