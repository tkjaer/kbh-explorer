import type { Settings, UserData } from './userStore.ts';

export const USERDATA_FORMAT = 'kbh-explorer-userdata';
export const USERDATA_VERSION = 1;

export interface UserDataFile {
  format: typeof USERDATA_FORMAT;
  version: typeof USERDATA_VERSION;
  exportedAt: string;
  seen: [id: string, ts: number][];
  stars: [id: string, ts: number][];
  settings: Settings;
}

export function exportUserData(d: UserData, now = new Date()): UserDataFile {
  return {
    format: USERDATA_FORMAT,
    version: USERDATA_VERSION,
    exportedAt: now.toISOString(),
    seen: [...d.seen],
    stars: [...d.stars],
    settings: { ...d.settings },
  };
}

const ID_RE = /^[\p{L}\p{N}_.-]{1,100}$/u;

function readPairs(v: unknown, field: string): Map<string, number> {
  if (!Array.isArray(v)) throw new Error(`"${field}" must be an array`);
  const m = new Map<string, number>();
  for (const pair of v) {
    if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !ID_RE.test(pair[0]) || !Number.isFinite(pair[1])) {
      throw new Error(`Invalid entry in "${field}": ${JSON.stringify(pair).slice(0, 80)}`);
    }
    m.set(pair[0], pair[1]);
  }
  return m;
}

/** Parses and validates an exported file. Throws with a readable message on invalid input. */
export function parseUserDataFile(input: unknown): UserData {
  const f = input as Partial<UserDataFile> | null;
  if (!f || typeof f !== 'object' || f.format !== USERDATA_FORMAT) throw new Error('Not a kbh-explorer user data file');
  if (f.version !== USERDATA_VERSION) throw new Error(`Unsupported user data version: ${String(f.version)}`);
  const settings = f.settings && typeof f.settings === 'object' && !Array.isArray(f.settings) ? f.settings : {};
  return { seen: readPairs(f.seen, 'seen'), stars: readPairs(f.stars, 'stars'), settings: { ...settings } };
}

/** Merges imported data into existing: union of seen (earliest timestamp wins) and stars; imported settings win. */
export function mergeUserData(a: UserData, b: UserData): UserData {
  const seen = new Map(a.seen);
  for (const [id, ts] of b.seen) seen.set(id, Math.min(ts, seen.get(id) ?? Infinity));
  const stars = new Map(a.stars);
  for (const [id, ts] of b.stars) if (!stars.has(id)) stars.set(id, ts);
  return { seen, stars, settings: { ...a.settings, ...b.settings } };
}
