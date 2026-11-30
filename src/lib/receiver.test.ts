import { describe, expect, it } from 'vitest';
import raw from '../data/fixtures/raw-hits.json';
import { normalizeHit, type EsHit } from '../data/kbhAdapter.ts';
import type { PhotoRecord } from '../data/types.ts';
import { loaderBookmarklet } from './loader.ts';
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

describe('loaderBookmarklet', () => {
  it('produces a parseable javascript: URL that injects the hosted script', () => {
    const url = loaderBookmarklet('https://tkjaer.github.io/kbh-explorer/');
    expect(url.startsWith('javascript:')).toBe(true);
    const body = url.slice('javascript:'.length);
    expect(() => new Function(body)).not.toThrow();
    const appended: { src?: string }[] = [];
    const fakeWindow: Record<string, unknown> = {};
    const fn = new Function('location', 'window', 'document', 'alert', body);
    fn(
      { hostname: 'kbhbilleder.dk' },
      fakeWindow,
      { createElement: () => ({}), body: { appendChild: (s: { src?: string }) => appended.push(s) } },
      () => {},
    );
    expect(fakeWindow.__KBHX_APP).toBe('https://tkjaer.github.io/kbh-explorer/');
    expect(appended[0].src).toMatch(/^https:\/\/tkjaer\.github\.io\/kbh-explorer\/bookmarklet\.js\?t=\d+$/);
    let alerted = false;
    fn({ hostname: 'example.com' }, {}, {}, () => (alerted = true));
    expect(alerted).toBe(true);
  });
});
