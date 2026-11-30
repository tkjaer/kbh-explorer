<script lang="ts">
  import { clearCatalog } from '../data/catalogStore.ts';
  import { app } from '../lib/app.svelte.ts';
  import { downloadJson, installCatalog, loadSampleFile, readJsonFile } from '../lib/catalogActions.ts';
  import { loaderBookmarklet } from '../lib/loader.ts';
  import { t } from '../lib/strings.ts';
  import { exportUserData, mergeUserData, parseUserDataFile } from '../user/exportImport.ts';
  import { replaceUserData } from '../user/userStore.ts';

  const appUrl = new URL(import.meta.env.BASE_URL, location.origin).href;
  const loader = loaderBookmarklet(appUrl);
  let catalogMsg = $state('');
  let userMsg = $state('');
  let busy = $state(false);
  const meta = $derived(app.catalog?.meta);
  const counts = $derived.by(() => {
    void app.userVersion;
    return { seen: app.user.seen.size, stars: app.user.stars.size };
  });
  let bmLink: HTMLAnchorElement;
  $effect(() => {
    // Svelte refuses javascript: URLs in markup; set the attribute directly.
    bmLink.setAttribute('href', loader);
  });

  async function run(fn: () => Promise<string>, set: (m: string) => void) {
    busy = true;
    try {
      set(await fn());
    } catch (e) {
      set(t.importFailed((e as Error).message));
    } finally {
      busy = false;
    }
  }
  function pickCatalog(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!f) return;
    void run(
      async () => {
        const { count, rejected } = await installCatalog(await readJsonFile(f));
        return t.importDone(count, rejected);
      },
      (m) => (catalogMsg = m),
    );
  }
  function sample(name: 'sample.json' | 'dev-sample.json') {
    void run(
      async () => {
        const { count, rejected } = await loadSampleFile(name);
        return t.importDone(count, rejected);
      },
      (m) => (catalogMsg = m),
    );
  }
  async function clear() {
    if (!confirm(t.clearCatalogConfirm)) return;
    await clearCatalog();
    location.reload();
  }
  function exportData() {
    app.flushSeen();
    downloadJson(`kbh-explorer-userdata-${new Date().toISOString().slice(0, 10)}.json`, exportUserData(app.user));
  }
  function pickUserData(mode: 'merge' | 'replace') {
    return (e: Event & { currentTarget: HTMLInputElement }) => {
      const f = e.currentTarget.files?.[0];
      e.currentTarget.value = '';
      if (!f) return;
      void run(
        async () => {
          const incoming = parseUserDataFile(await readJsonFile(f));
          if (mode === 'replace' && !confirm(t.importUserDataReplaceConfirm)) return '';
          app.flushSeen();
          const next = mode === 'merge' ? mergeUserData(app.user, incoming) : incoming;
          await replaceUserData(next);
          app.setUserData(next);
          return t.userImportDone(next.seen.size, next.stars.size);
        },
        (m) => (userMsg = m),
      );
    };
  }
</script>

<div class="page" data-testid="import-page">
  <a href={app.hash()} class="back">{t.backToExplore}</a>
  <h1>{t.importTitle}</h1>
  <p class="muted">{t.unofficial}</p>

  <section>
    <h2>{t.importCatalog}</h2>
    <p data-testid="catalog-info">
      {meta ? t.importCatalogInfo(meta.count, new Date(meta.fetchedAt).toLocaleString('da-DK')) : t.importCatalogNone}
    </p>
    <h3>{t.importStepsTitle}</h3>
    <ol>
      {#each t.importSteps as s, i (i)}<li>{s}</li>{/each}
    </ol>
    <p>
      <!-- svelte-ignore a11y_missing_attribute, a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <a bind:this={bmLink} class="bm" draggable="true" onclick={(e) => e.preventDefault()} data-testid="bookmarklet">
        {t.bookmarkletLabel}
      </a>
    </p>
    <p class="muted small">{t.bookmarkletNote}</p>
    <div class="row">
      <label class="btn">
        {t.importFile}
        <input type="file" accept=".json,application/json" onchange={pickCatalog} hidden data-testid="catalog-file" />
      </label>
      <button disabled={busy} onclick={() => sample('sample.json')}>{t.welcomeSample}</button>
      {#if import.meta.env.DEV}<button disabled={busy} onclick={() => sample('dev-sample.json')}>
          {t.welcomeDevSample}
        </button>{/if}
      {#if meta}<button class="danger" onclick={clear}>{t.clearCatalog}</button>{/if}
    </div>
    {#if catalogMsg}<p class="msg" data-testid="catalog-msg">{catalogMsg}</p>{/if}
  </section>

  <section>
    <h2>{t.userDataTitle}</h2>
    <p data-testid="userdata-info">{t.userDataInfo(counts.seen, counts.stars)}</p>
    <div class="row">
      <button onclick={exportData} data-testid="export-user">{t.exportUserData}</button>
      <label class="btn">
        {t.importUserDataMerge}
        <input
          type="file"
          accept=".json,application/json"
          onchange={pickUserData('merge')}
          hidden
          data-testid="import-user"
        />
      </label>
      <label class="btn">
        {t.importUserDataReplace}
        <input type="file" accept=".json,application/json" onchange={pickUserData('replace')} hidden />
      </label>
    </div>
    {#if userMsg}<p class="msg" data-testid="user-msg">{userMsg}</p>{/if}
  </section>

  <section class="muted small">
    <p>
      {t.attribution}. Images are loaded directly from kbhbilleder.dk and are never copied or re-hosted by this tool.
    </p>
  </section>
</div>

<style>
  .page {
    max-width: 760px;
    margin: 0 auto;
    padding: 24px 20px 60px;
    overflow-y: auto;
    height: 100%;
    box-sizing: border-box;
  }
  section {
    margin-top: 28px;
  }
  h1 {
    margin: 12px 0 4px;
  }
  h2 {
    font-size: 18px;
    border-bottom: 1px solid var(--border);
    padding-bottom: 6px;
  }
  h3 {
    font-size: 15px;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 12px;
  }
  .row {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
  }
  .bm {
    display: inline-block;
    background: var(--accent);
    color: #fff;
    padding: 10px 16px;
    border-radius: 8px;
    font-weight: 600;
    text-decoration: none;
    cursor: grab;
  }
  .msg {
    background: var(--hover);
    padding: 8px 12px;
    border-radius: 6px;
  }
  .danger {
    color: #b00;
  }
  li {
    margin-bottom: 6px;
  }
</style>
