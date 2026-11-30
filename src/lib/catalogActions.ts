import { saveCatalog } from '../data/catalogStore.ts';
import type { CatalogMeta, PhotoRecord } from '../data/types.ts';
import { parseCatalogFile } from '../data/validate.ts';
import { app } from './app.svelte.ts';

/** Validates, persists and activates a catalog. Returns the number of rejected records. */
export async function installCatalog(input: unknown): Promise<{ count: number; rejected: number }> {
  const { file, rejected } = parseCatalogFile(input);
  await activate(file.records, file.meta);
  return { count: file.records.length, rejected };
}

export async function activate(records: PhotoRecord[], meta: CatalogMeta) {
  await saveCatalog(records, meta);
  app.setCatalog(records, meta);
}

export async function loadSampleFile(name: 'sample.json' | 'dev-sample.json') {
  const res = await fetch(import.meta.env.BASE_URL + name);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return installCatalog(await res.json());
}

export async function readJsonFile(file: File): Promise<unknown> {
  return JSON.parse(await file.text());
}

export function downloadJson(name: string, data: unknown) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** The `javascript:` loader that injects the hosted bookmarklet script into kbhbilleder.dk. */
export function loaderBookmarklet(appUrl: string): string {
  const u = JSON.stringify(appUrl);
  return (
    'javascript:(()=>{if(location.hostname!=="kbhbilleder.dk"){alert("Open kbhbilleder.dk first, then click this bookmark.");return}' +
    `window.__KBHX_APP=${u};var s=document.createElement("script");s.src=${u}+"bookmarklet.js?t="+Date.now();document.body.appendChild(s)})()`
  );
}
