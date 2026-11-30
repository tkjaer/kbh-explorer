import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import raw from '../data/fixtures/raw-hits.json';
import { clearCatalog, loadCatalog, saveCatalog } from '../data/catalogStore.ts';
import { buildMeta, normalizeHit, type EsHit } from '../data/kbhAdapter.ts';
import type { PhotoRecord } from '../data/types.ts';
import { exportUserData, mergeUserData, parseUserDataFile } from './exportImport.ts';
import { loadUserData, putSeen, putSetting, replaceUserData, setStar } from './userStore.ts';

describe('catalogStore', () => {
  it('saves and loads a catalog, replacing previous data', async () => {
    const records = (raw as unknown as EsHit[]).map(normalizeHit) as PhotoRecord[];
    const many = Array.from({ length: 12_000 }, (_, i) => ({ ...records[i % records.length], id: `kbharkiv-${i}` }));
    await saveCatalog(many, buildMeta(many));
    expect((await loadCatalog())!.records).toHaveLength(12_000);
    await saveCatalog(records, buildMeta(records));
    const loaded = (await loadCatalog())!;
    expect(loaded.records).toEqual(records);
    expect(loaded.meta.count).toBe(records.length);
    await clearCatalog();
    expect(await loadCatalog()).toBeNull();
  });
});

describe('userStore + export/import', () => {
  it('persists seen, stars and settings and round-trips through export', async () => {
    await putSeen([
      ['kbharkiv-1', 100],
      ['kbharkiv-2', 200],
    ]);
    await setStar('kbharkiv-2', 300);
    await setStar('kbharkiv-3', 400);
    await setStar('kbharkiv-3', null);
    await putSetting('lastView', '#/?q=x');
    const d = await loadUserData();
    expect(d.seen.size).toBe(2);
    expect([...d.stars.keys()]).toEqual(['kbharkiv-2']);
    expect(d.settings.lastView).toBe('#/?q=x');

    const file = JSON.parse(JSON.stringify(exportUserData(d, new Date(0))));
    expect(file).toMatchObject({ format: 'kbh-explorer-userdata', version: 1, exportedAt: '1970-01-01T00:00:00.000Z' });
    expect(parseUserDataFile(file)).toEqual(d);

    await replaceUserData({ seen: new Map(), stars: new Map(), settings: {} });
    expect((await loadUserData()).seen.size).toBe(0);
  });

  it('merges (earliest seen wins, stars unioned)', () => {
    const a = { seen: new Map([['x-1', 50]]), stars: new Map([['x-1', 1]]), settings: { a: 1 } };
    const b = {
      seen: new Map([
        ['x-1', 10],
        ['x-2', 20],
      ]),
      stars: new Map([['x-2', 2]]),
      settings: { b: 2 },
    };
    const m = mergeUserData(a, b);
    expect([...m.seen]).toEqual([
      ['x-1', 10],
      ['x-2', 20],
    ]);
    expect([...m.stars.keys()]).toEqual(['x-1', 'x-2']);
    expect(m.settings).toEqual({ a: 1, b: 2 });
  });

  it('rejects invalid files', () => {
    expect(() => parseUserDataFile({ format: 'nope' })).toThrow(/Not a kbh-explorer/);
    expect(() => parseUserDataFile({ format: 'kbh-explorer-userdata', version: 2 })).toThrow(/version/);
    expect(() =>
      parseUserDataFile({ format: 'kbh-explorer-userdata', version: 1, seen: [['<script>', 1]], stars: [] }),
    ).toThrow(/Invalid entry/);
  });
});
