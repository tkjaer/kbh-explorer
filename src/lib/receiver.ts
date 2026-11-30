import { SOURCE_ORIGIN } from '../data/kbhAdapter.ts';
import { PROTOCOL_VERSION, type SourceToExplorer } from '../data/protocol.ts';
import type { CatalogMeta, PhotoRecord } from '../data/types.ts';
import { validateMeta, validateRecords } from '../data/validate.ts';

export type ReceiveResult =
  | { kind: 'ignored' }
  | { kind: 'progress'; received: number; expected: number }
  | { kind: 'done'; records: PhotoRecord[]; meta: CatalogMeta; rejected: number }
  | { kind: 'error'; message: string };

/** Accumulates catalog chunks sent by the bookmarklet. Only messages from the source origin are accepted. */
export class CatalogReceiver {
  private records: PhotoRecord[] = [];
  private ids = new Set<string>();
  private rejected = 0;
  private meta: unknown = null;
  private expectedChunks = 0;
  private nextSeq = 0;

  constructor(private allowedOrigin = SOURCE_ORIGIN) {}

  handle(origin: string, data: unknown): ReceiveResult {
    if (origin !== this.allowedOrigin) return { kind: 'ignored' };
    const msg = data as SourceToExplorer | null;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return { kind: 'ignored' };
    switch (msg.type) {
      case 'kbhx-meta':
        if (msg.v !== PROTOCOL_VERSION)
          return { kind: 'error', message: `Unsupported protocol version ${String(msg.v)}` };
        this.records = [];
        this.ids.clear();
        this.rejected = 0;
        this.meta = msg.meta;
        this.expectedChunks = Number(msg.chunks) || 0;
        this.nextSeq = 0;
        return { kind: 'progress', received: 0, expected: this.expectedChunks };
      case 'kbhx-chunk': {
        if (this.meta === null) return { kind: 'error', message: 'Chunk received before metadata' };
        if (msg.seq !== this.nextSeq) return { kind: 'error', message: `Out-of-order chunk ${msg.seq}` };
        this.nextSeq++;
        const { records, rejected } = validateRecords(msg.records);
        this.rejected += rejected;
        for (const r of records) {
          if (this.ids.has(r.id)) this.rejected++;
          else {
            this.ids.add(r.id);
            this.records.push(r);
          }
        }
        return { kind: 'progress', received: this.nextSeq, expected: this.expectedChunks };
      }
      case 'kbhx-done':
        if (this.meta === null) return { kind: 'error', message: 'Done received before metadata' };
        if (this.nextSeq !== this.expectedChunks) {
          return { kind: 'error', message: `Expected ${this.expectedChunks} chunks, got ${this.nextSeq}` };
        }
        if (!this.records.length) return { kind: 'error', message: 'No valid records received' };
        return {
          kind: 'done',
          records: this.records,
          meta: validateMeta(this.meta, this.records.length),
          rejected: this.rejected,
        };
      default:
        return { kind: 'ignored' };
    }
  }
}
