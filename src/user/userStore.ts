import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

/** User data lives in its own database, independent of the (replaceable) catalog cache. */
interface UserDB extends DBSchema {
  seen: { key: string; value: number };
  stars: { key: string; value: number };
  settings: { key: string; value: unknown };
}

export type Settings = Record<string, unknown>;

export interface UserData {
  /** photo id → first seen (ms since epoch) */
  seen: Map<string, number>;
  /** photo id → starred at (ms since epoch) */
  stars: Map<string, number>;
  settings: Settings;
}

let dbp: Promise<IDBPDatabase<UserDB>> | null = null;
const db = () =>
  (dbp ??= openDB<UserDB>('kbhx-user', 1, {
    upgrade(d) {
      d.createObjectStore('seen');
      d.createObjectStore('stars');
      d.createObjectStore('settings');
    },
  }));

async function readMap(store: 'seen' | 'stars'): Promise<Map<string, number>> {
  const d = await db();
  const [keys, values] = await Promise.all([d.getAllKeys(store), d.getAll(store)]);
  return new Map(keys.map((k, i) => [k, values[i]]));
}

export async function loadUserData(): Promise<UserData> {
  const d = await db();
  const [seen, stars, keys, values] = await Promise.all([
    readMap('seen'),
    readMap('stars'),
    d.getAllKeys('settings'),
    d.getAll('settings'),
  ]);
  return { seen, stars, settings: Object.fromEntries(keys.map((k, i) => [k, values[i]])) };
}

export async function putSeen(entries: [string, number][]): Promise<void> {
  if (!entries.length) return;
  const tx = (await db()).transaction('seen', 'readwrite');
  for (const [id, ts] of entries) tx.store.put(ts, id);
  await tx.done;
}

export async function setStar(id: string, ts: number | null): Promise<void> {
  const d = await db();
  if (ts === null) await d.delete('stars', id);
  else await d.put('stars', ts, id);
}

export async function putSetting(key: string, value: unknown): Promise<void> {
  await (await db()).put('settings', value, key);
}

export async function replaceUserData(data: UserData): Promise<void> {
  const tx = (await db()).transaction(['seen', 'stars', 'settings'], 'readwrite');
  const seen = tx.objectStore('seen');
  const stars = tx.objectStore('stars');
  const settings = tx.objectStore('settings');
  await Promise.all([seen.clear(), stars.clear(), settings.clear()]);
  for (const [id, ts] of data.seen) seen.put(ts, id);
  for (const [id, ts] of data.stars) stars.put(ts, id);
  for (const [k, v] of Object.entries(data.settings)) settings.put(v, k);
  await tx.done;
}
