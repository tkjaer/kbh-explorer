import { describe, expect, it } from 'vitest';
import raw from '../data/fixtures/raw-hits.json';
import { normalizeHit, type EsHit } from '../data/kbhAdapter.ts';
import type { PhotoRecord } from '../data/types.ts';
import { CatalogReceiver } from './receiver.ts';

const records = (raw as unknown as EsHit[]).map(normalizeHit) as PhotoRecord[];
const SRC = 'https://kbhbilleder.dk';
const meta = { source: 'kbhbilleder.dk', fetchedAt: '2026-01-01T00:00:00Z', count: records.length };

describe('CatalogReceiver', () => {
  it('accepts a full transfer from the source origin', () => {
    const r = new CatalogReceiver();
    expect(r.handle(SRC, { type: 'kbhx-meta', v: 1, meta, chunks: 2 }).kind).toBe('progress');
    r.handle(SRC, { type: 'kbhx-chunk', seq: 0, records: records.slice(0, 10) });
    r.handle(SRC, { type: 'kbhx-chunk', seq: 1, records: [...records.slice(10), { evil: true }, records[0]] });
    const done = r.handle(SRC, { type: 'kbhx-done', count: records.length });
    expect(done.kind).toBe('done');
    if (done.kind === 'done') {
      expect(done.records).toHaveLength(records.length);
      expect(done.rejected).toBe(2);
      expect(done.meta.count).toBe(records.length);
    }
  });

  it('ignores other origins and junk, and rejects broken sequences', () => {
    const r = new CatalogReceiver();
    expect(r.handle('https://evil.example', { type: 'kbhx-meta', v: 1, meta, chunks: 1 }).kind).toBe('ignored');
    expect(r.handle(SRC, 'hello').kind).toBe('ignored');
    expect(r.handle(SRC, { type: 'kbhx-chunk', seq: 0, records }).kind).toBe('error');
    r.handle(SRC, { type: 'kbhx-meta', v: 1, meta, chunks: 2 });
    expect(r.handle(SRC, { type: 'kbhx-chunk', seq: 1, records }).kind).toBe('error');
    r.handle(SRC, { type: 'kbhx-chunk', seq: 0, records });
    expect(r.handle(SRC, { type: 'kbhx-done', count: 1 }).kind).toBe('error');
    expect(r.handle(SRC, { type: 'kbhx-meta', v: 9, meta, chunks: 1 }).kind).toBe('error');
  });
});
