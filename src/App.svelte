<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { decodeViewState, parseRoute } from './core/urlState.ts';
  import { loadCatalog } from './data/catalogStore.ts';
  import { app } from './lib/app.svelte.ts';
  import { loadSampleFile } from './lib/catalogActions.ts';
  import { t } from './lib/strings.ts';
  import { loadUserData } from './user/userStore.ts';
  import Feed from './ui/Feed.svelte';
  import Filters from './ui/Filters.svelte';
  import ImportPage from './ui/ImportPage.svelte';
  import Lightbox from './ui/Lightbox.svelte';
  import MapPane from './ui/MapPane.svelte';
  import ReceivePage from './ui/ReceivePage.svelte';

  let loadError = $state('');
  let lastHash = '';

  onMount(() => {
    app.route = parseRoute(location.hash);
    void (async () => {
      try {
        const [user, cat] = await Promise.all([loadUserData(), loadCatalog()]);
        app.setUserData(user);
        if (cat) app.setCatalog(cat.records, cat.meta);
        const hasState = location.hash.includes('?');
        const saved = typeof user.settings.lastView === 'string' ? user.settings.lastView : '';
        app.applyViewState(decodeViewState(hasState || !saved ? location.hash : saved));
      } catch (e) {
        loadError = (e as Error).message;
      }
      app.ready = true;
    })();

    const onHash = () => {
      if (location.hash === lastHash) return;
      app.route = parseRoute(location.hash);
      if (app.route === 'explore' && location.hash.includes('?')) app.applyViewState(decodeViewState(location.hash));
    };
    const onHide = () => app.flushSeen();
    window.addEventListener('hashchange', onHash);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  });

  // Keep a valid current photo as results change.
  $effect(() => {
    void app.results;
    untrack(() => app.reconcileCurrent());
  });

  // Mirror view state into the URL hash (replaceState: no history spam) and remember it.
  let urlTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    if (!app.ready || app.route !== 'explore' || !app.catalog) return;
    const h = app.hash();
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      if (h === location.hash) return;
      lastHash = h;
      history.replaceState(null, '', h);
      app.saveLastView(h);
    }, 300);
  });

  function onKey(e: KeyboardEvent) {
    if (app.route !== 'explore' || !app.catalog) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (el?.closest('input, textarea, select, [contenteditable]')) {
      if (e.key === 'Escape') el.blur();
      return;
    }
    // The large view handles zoom keys first (e.g. Esc resets the zoom before closing).
    if (app.lightbox && app.lightboxKeys?.(e.key)) {
      e.preventDefault();
      return;
    }
    const handled = (() => {
      switch (e.key) {
        case 'j':
        case 'ArrowDown':
          if (e.key === 'ArrowDown' && !app.lightbox) return false;
          app.step(1);
          return true;
        case 'k':
        case 'ArrowUp':
          if (e.key === 'ArrowUp' && !app.lightbox) return false;
          app.step(-1);
          return true;
        case 'ArrowRight':
          if (!app.lightbox) return false;
          app.step(1);
          return true;
        case 'ArrowLeft':
          if (!app.lightbox) return false;
          app.step(-1);
          return true;
        case 's':
          app.toggleStar(app.currentIdx);
          return true;
        case 'x':
          app.markSeen(app.currentIdx);
          app.step(1);
          return true;
        case ' ':
        case 'Enter':
          if (el?.closest('button, a')) return false;
          if (app.lightbox) app.lightbox = false;
          else app.openLightbox();
          return true;
        case 'Escape':
          if (app.lightbox) app.lightbox = false;
          else if (app.filtersOpen) app.filtersOpen = false;
          else return false;
          return true;
        case 'u':
          app.filters.unseen = !app.filters.unseen;
          return true;
        case 'n':
          app.nearestUnseen();
          return true;
        case '/':
          document.querySelector<HTMLInputElement>('[data-testid="search"]')?.focus();
          return true;
      }
      return false;
    })();
    if (handled) e.preventDefault();
  }

  async function sample(name: 'sample.json' | 'dev-sample.json') {
    try {
      await loadSampleFile(name);
    } catch (e) {
      loadError = (e as Error).message;
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#if app.route === 'receive'}
  <ReceivePage />
{:else}
  <div class="shell">
    <header>
      <a class="brand" href={app.catalog ? app.hash() : '#/'} onclick={() => (app.route = 'explore')}>
        📷 <span class="brand-name">{t.appName}</span>
      </a>
      {#if app.catalog && app.route === 'explore'}
        <button
          class="filters-btn"
          onclick={() => (app.filtersOpen = !app.filtersOpen)}
          aria-expanded={app.filtersOpen}
        >
          {t.filters}
        </button>
        <span class="stats" data-testid="stats">
          <b>{t.results(app.results.length)}</b>
          <span class="progress" data-testid="progress">· {t.seenProgress(app.seenInResults, app.results.length)}</span>
          <span class="bar">
            <i style:width="{app.results.length ? (100 * app.seenInResults) / app.results.length : 0}%"></i>
          </span>
        </span>
      {/if}
      <span class="spacer"></span>
      <a href="#/import" class:active={app.route === 'import'}>{t.navImport}</a>
      <a class="about" href="https://github.com/tkjaer/kbh-explorer" target="_blank" rel="noopener">{t.about}</a>
    </header>

    {#if !app.ready}
      <p class="center">{t.loading}</p>
    {:else if app.route === 'import'}
      <ImportPage />
    {:else if !app.catalog}
      <div class="welcome" data-testid="welcome">
        <h1>{t.welcomeTitle}</h1>
        <p>{t.welcomeBody}</p>
        <p class="muted">{t.unofficial}</p>
        <div class="row">
          <a class="primary" href="#/import">{t.welcomeImport}</a>
          <button onclick={() => sample('sample.json')} data-testid="load-sample">{t.welcomeSample}</button>
          {#if import.meta.env.DEV}<button onclick={() => sample('dev-sample.json')}>{t.welcomeDevSample}</button>{/if}
        </div>
        {#if loadError}<p class="error">{loadError}</p>{/if}
      </div>
    {:else}
      <div class="explore" class:filters-open={app.filtersOpen}>
        <aside class="side"><Filters /></aside>
        <button class="scrim" aria-label={t.close} onclick={() => (app.filtersOpen = false)}></button>
        <main class="feed-col"><Feed /></main>
        <section class="map-col"><MapPane /></section>
      </div>
      <Lightbox />
    {/if}
  </div>
{/if}

<style>
  .shell {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  header {
    height: var(--header-h);
    flex: none;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0 14px;
    border-bottom: 1px solid var(--border);
    background: var(--card);
    font-size: 14px;
    white-space: nowrap;
  }
  .brand {
    font-weight: 700;
    color: inherit;
    text-decoration: none;
    font-size: 16px;
  }
  header a {
    text-decoration: none;
  }
  header a.active {
    text-decoration: underline;
  }
  .stats {
    min-width: 0;
    display: flex;
    gap: 6px;
    align-items: center;
    overflow: hidden;
    color: var(--muted);
  }
  .stats b {
    color: var(--text);
  }
  .bar {
    width: 80px;
    height: 6px;
    background: var(--border);
    border-radius: 3px;
    overflow: hidden;
    flex: none;
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--seen);
  }
  .spacer {
    flex: 1;
  }
  .filters-btn {
    display: none;
  }
  .center {
    text-align: center;
    margin-top: 20vh;
  }
  .welcome {
    max-width: 640px;
    margin: 10vh auto 0;
    padding: 0 20px;
  }
  .welcome .row {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    align-items: center;
  }
  .primary {
    background: var(--accent);
    color: #fff;
    padding: 8px 14px;
    border-radius: 8px;
    text-decoration: none;
    font-weight: 600;
  }
  .muted {
    color: var(--muted);
    font-size: 13px;
  }
  .error {
    color: #b00;
  }
  .explore {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 290px minmax(360px, 1fr) minmax(320px, 0.9fr);
    grid-template-areas: 'side feed map';
  }
  .side {
    grid-area: side;
    overflow-y: auto;
    border-right: 1px solid var(--border);
    background: var(--card);
  }
  .feed-col {
    grid-area: feed;
    min-width: 0;
    min-height: 0;
  }
  .map-col {
    grid-area: map;
    min-height: 0;
    border-left: 1px solid var(--border);
  }
  .scrim {
    display: none;
  }
  @media (max-width: 1100px) {
    .explore {
      grid-template-columns: minmax(320px, 1fr) minmax(280px, 0.8fr);
      grid-template-areas: 'feed map';
      position: relative;
    }
    .filters-btn {
      display: inline-block;
    }
    .side {
      position: absolute;
      z-index: 20;
      top: 0;
      bottom: 0;
      left: 0;
      width: min(320px, 90vw);
      transform: translateX(-100%);
      transition: transform 0.2s;
      box-shadow: 0 0 20px rgb(0 0 0 / 0.2);
    }
    .filters-open .side {
      transform: none;
    }
    .filters-open .scrim {
      display: block;
      position: absolute;
      inset: 0;
      z-index: 19;
      background: rgb(0 0 0 / 0.2);
      border: 0;
      border-radius: 0;
    }
  }
  @media (max-width: 760px) {
    .explore {
      grid-template-columns: 1fr;
      grid-template-rows: 32vh 1fr;
      grid-template-areas: 'map' 'feed';
    }
    .map-col {
      border-left: 0;
      border-bottom: 1px solid var(--border);
    }
    .progress,
    .bar,
    .about,
    .brand-name {
      display: none;
    }
    header {
      gap: 10px;
      padding: 0 10px;
    }
  }
</style>
