<script lang="ts">
  import { onMount } from 'svelte';
  import { SOURCE_ORIGIN } from '../data/kbhAdapter.ts';
  import { PROTOCOL_VERSION, type ExplorerToSource } from '../data/protocol.ts';
  import { app } from '../lib/app.svelte.ts';
  import { activate } from '../lib/catalogActions.ts';
  import { CatalogReceiver } from '../lib/receiver.ts';
  import { t } from '../lib/strings.ts';

  let msg = $state<string>(t.receiveWaiting);
  let done = $state(false);
  let error = $state(false);

  onMount(() => {
    const opener = window.opener as Window | null;
    if (!opener) {
      msg = t.receiveNoOpener;
      error = true;
      return;
    }
    const reply = (m: ExplorerToSource) => opener.postMessage(m, SOURCE_ORIGIN);
    const rx = new CatalogReceiver();
    const onMessage = async (e: MessageEvent) => {
      if (e.source !== opener) return;
      const r = rx.handle(e.origin, e.data);
      if (r.kind === 'progress') msg = t.receiveProgress(r.received, r.expected);
      else if (r.kind === 'error') {
        msg = t.importFailed(r.message);
        error = true;
        reply({ type: 'kbhx-error', message: r.message });
      } else if (r.kind === 'done') {
        msg = t.receiveSaving;
        try {
          await activate(r.records, r.meta);
          msg = t.receiveDone(r.records.length) + (r.rejected ? ` (${r.rejected} skipped)` : '');
          done = true;
          reply({ type: 'kbhx-ack', count: r.records.length, rejected: r.rejected });
        } catch (err) {
          msg = t.importFailed((err as Error).message);
          error = true;
          reply({ type: 'kbhx-error', message: (err as Error).message });
        }
      }
    };
    window.addEventListener('message', onMessage);
    reply({ type: 'kbhx-ready', v: PROTOCOL_VERSION });
    return () => window.removeEventListener('message', onMessage);
  });
</script>

<div class="page" data-testid="receive-page">
  <h1>{t.receiveTitle}</h1>
  <p class:error data-testid="receive-status">{msg}</p>
  {#if done}
    <a class="go" href="#/" onclick={() => (app.route = 'explore')}>{t.receiveOpen}</a>
  {:else if error}
    <a href="#/import">{t.navImport}</a>
  {/if}
</div>

<style>
  .page {
    max-width: 600px;
    margin: 60px auto;
    padding: 0 20px;
  }
  .error {
    color: #b00;
  }
  .go {
    display: inline-block;
    background: var(--accent);
    color: #fff;
    padding: 10px 16px;
    border-radius: 8px;
    text-decoration: none;
    font-weight: 600;
  }
</style>
