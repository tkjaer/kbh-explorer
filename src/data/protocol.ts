import type { CatalogMeta, PhotoRecord } from './types.ts';

/** postMessage protocol between the bookmarklet (on kbhbilleder.dk) and the explorer's #/receive page. */
export const PROTOCOL_VERSION = 1;

export type SourceToExplorer =
  | { type: 'kbhx-meta'; v: typeof PROTOCOL_VERSION; meta: CatalogMeta; chunks: number }
  | { type: 'kbhx-chunk'; seq: number; records: PhotoRecord[] }
  | { type: 'kbhx-done'; count: number };

export type ExplorerToSource =
  | { type: 'kbhx-ready'; v: typeof PROTOCOL_VERSION }
  | { type: 'kbhx-ack'; count: number; rejected: number }
  | { type: 'kbhx-error'; message: string };

export const CHUNK_SIZE = 5000;
