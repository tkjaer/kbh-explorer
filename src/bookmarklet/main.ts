/**
 * Runs on https://kbhbilleder.dk (injected by the loader bookmarklet). Pages politely through the
 * site's own search API (same-origin), normalizes records via the adapter and hands them to the
 * explorer via postMessage, or offers them as a JSON download.
 */
import { buildMeta, buildPageQuery, PAGE_SIZE, parsePage, SEARCH_PATH, type EsResponse } from '../data/kbhAdapter.ts';
import { CHUNK_SIZE, PROTOCOL_VERSION, type ExplorerToSource, type SourceToExplorer } from '../data/protocol.ts';
import type { CatalogFile, PhotoRecord } from '../data/types.ts';

declare global {
  interface Window {
    __KBHX_APP?: string;
    __KBHX_OPTS?: { limit?: number; pageSize?: number; delayMs?: number; licenses?: string[] };
    __KBHX_RUNNING?: boolean;
  }
}

const TOOL = 'kbh-explorer';
const appUrl = window.__KBHX_APP || 'https://tkjaer.github.io/kbh-explorer/';
const appOrigin = new URL(appUrl).origin;
const opts = window.__KBHX_OPTS ?? {};
const pageSize = Math.min(opts.pageSize ?? PAGE_SIZE, PAGE_SIZE);
const delayMs = opts.delayMs ?? 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- overlay UI (shadow DOM so the host page's CSS can't interfere) ----
const host = document.createElement('div');
host.id = 'kbhx-overlay';
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = `
<style>
  .box{position:fixed;z-index:2147483647;right:16px;bottom:16px;width:340px;background:#fff;color:#222;
    font:14px/1.4 system-ui,sans-serif;border-radius:10px;box-shadow:0 6px 30px rgb(0 0 0/.3);padding:14px 16px}
  h3{margin:0 0 6px;font-size:15px} .muted{color:#666;font-size:12px}
  .bar{height:8px;background:#eee;border-radius:4px;overflow:hidden;margin:10px 0}
  .bar i{display:block;height:100%;width:0;background:#2563eb;transition:width .3s}
  .row{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
  button{font:inherit;padding:6px 10px;border-radius:6px;border:1px solid #ccc;background:#f6f6f6;cursor:pointer}
  button.primary{background:#2563eb;color:#fff;border-color:#2563eb}
  button[hidden]{display:none}
</style>
<div class="box" role="status">
  <h3>${TOOL} · catalog import</h3>
  <div class="muted">Unofficial community tool. Reads public metadata from this site's search API, about one request per second.</div>
  <div class="bar"><i></i></div>
  <div class="msg">Starting…</div>
  <div class="row">
    <button class="primary open" hidden>Open in ${TOOL}</button>
    <button class="dl" hidden>Download JSON</button>
    <button class="stop">Cancel</button>
  </div>
</div>`;
document.body.appendChild(host);
const $ = <T extends Element>(s: string) => root.querySelector(s) as T;
const bar = $<HTMLElement>('.bar i');
const msg = $<HTMLElement>('.msg');
const openBtn = $<HTMLButtonElement>('.open');
const dlBtn = $<HTMLButtonElement>('.dl');
const stopBtn = $<HTMLButtonElement>('.stop');
let cancelled = false;
stopBtn.onclick = () => {
  cancelled = true;
  window.__KBHX_RUNNING = false;
  host.remove();
};
const status = (text: string, frac?: number) => {
  msg.textContent = text;
  if (frac !== undefined) bar.style.width = `${Math.round(Math.min(1, frac) * 100)}%`;
};

async function fetchPage(searchAfter: unknown[] | undefined, size: number): Promise<EsResponse> {
  const body = JSON.stringify(buildPageQuery({ searchAfter, size, licenses: opts.licenses }));
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(SEARCH_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      if (res.ok) return (await res.json()) as EsResponse;
      if (res.status < 500 && res.status !== 429) throw new Error(`HTTP ${res.status}`);
      throw Object.assign(new Error(`HTTP ${res.status}`), { retry: true });
    } catch (e) {
      const retry = (e as { retry?: boolean }).retry || e instanceof TypeError;
      if (!retry || attempt >= 4) throw e;
      status(`Request failed (${(e as Error).message}); retrying…`);
      await sleep(2000 * 2 ** attempt);
    }
  }
}

async function harvest(): Promise<{ records: PhotoRecord[]; total: number }> {
  const byId = new Map<string, PhotoRecord>();
  let after: unknown[] | undefined;
  let total: number;
  let hits = 0;
  const limit = opts.limit ?? Infinity;
  do {
    if (cancelled) throw new Error('cancelled');
    const size = Math.min(pageSize, limit - hits);
    const page = parsePage(await fetchPage(after, size), size);
    total = page.total;
    hits += page.hitCount;
    for (const r of page.records) byId.set(r.id, r);
    after = page.next;
    const goal = Math.min(total, limit);
    status(
      `Fetched ${hits.toLocaleString()} of ${goal.toLocaleString()} · kept ${byId.size.toLocaleString()}`,
      hits / goal,
    );
    if (after && hits < limit) await sleep(delayMs);
  } while (after && hits < limit);
  return { records: [...byId.values()], total };
}

function download(file: CatalogFile) {
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kbh-explorer-catalog-${file.meta.fetchedAt.slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function sendTo(target: Window, file: CatalogFile) {
  const chunks = Math.ceil(file.records.length / CHUNK_SIZE);
  const post = (m: SourceToExplorer) => target.postMessage(m, appOrigin);
  post({ type: 'kbhx-meta', v: PROTOCOL_VERSION, meta: file.meta, chunks });
  for (let i = 0; i < chunks; i++) {
    post({ type: 'kbhx-chunk', seq: i, records: file.records.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE) });
  }
  post({ type: 'kbhx-done', count: file.records.length });
  status(`Sent ${file.records.length.toLocaleString()} records; waiting for ${TOOL} to save…`, 1);
}

async function main() {
  if (window.__KBHX_RUNNING) return;
  window.__KBHX_RUNNING = true;
  try {
    const { records, total } = await harvest();
    const file: CatalogFile = { format: 'kbh-explorer-catalog', version: 1, meta: buildMeta(records, total), records };
    status(`Done: ${records.length.toLocaleString()} photos ready.`, 1);
    stopBtn.textContent = 'Close';
    openBtn.hidden = false;
    dlBtn.hidden = false;
    dlBtn.onclick = () => download(file);

    let target: Window | null = null;
    window.addEventListener('message', (e: MessageEvent<ExplorerToSource>) => {
      if (e.origin !== appOrigin || !e.data || typeof e.data !== 'object') return;
      if (e.data.type === 'kbhx-ready' && e.source && e.source === target) sendTo(target, file);
      else if (e.data.type === 'kbhx-ack') {
        const rej = e.data.rejected ? ` (${e.data.rejected} rejected)` : '';
        status(`Saved ${e.data.count.toLocaleString()} photos in ${TOOL}${rej}. You can close this tab.`, 1);
      } else if (e.data.type === 'kbhx-error') status(`${TOOL} reported an error: ${e.data.message}`);
    });
    openBtn.onclick = () => {
      // window.open must run in a user gesture (popup blockers); the explorer announces itself with kbhx-ready.
      target = window.open(`${appUrl}#/receive`, 'kbh-explorer-receive');
      if (!target) status('Popup blocked. Allow popups for this site, or use Download JSON.');
      else status(`Waiting for ${TOOL} to open…`);
    };
  } catch (e) {
    if (!cancelled) status(`Import failed: ${(e as Error).message}. Try again later.`);
    window.__KBHX_RUNNING = false;
  }
}

void main();
