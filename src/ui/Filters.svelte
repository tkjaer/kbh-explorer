<script lang="ts">
  import { untrack } from 'svelte';
  import { defaultFilters, type SortMode } from '../core/filter.ts';
  import { FREE_LICENSES } from '../core/license.ts';
  import { app } from '../lib/app.svelte.ts';
  import { t } from '../lib/strings.ts';
  import YearRange from './YearRange.svelte';

  const facets = $derived(app.catalog?.facets ?? { districts: [], creators: [], licenses: [] });

  // Debounced text inputs; resync when filters change from elsewhere (URL, reset).
  let q = $state(app.filters.q);
  let creator = $state(app.filters.creator);
  $effect(() => {
    const v = app.filters.q;
    if (v !== untrack(() => q).trim()) q = v;
  });
  $effect(() => {
    const v = app.filters.creator;
    if (v !== untrack(() => creator).trim()) creator = v;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  function debounced(fn: () => void) {
    clearTimeout(timer);
    timer = setTimeout(fn, 250);
  }

  function toggleLicense(l: string, on: boolean) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local temporary
    const set = new Set(app.filters.licenses);
    if (on) set.add(l);
    else set.delete(l);
    app.filters.licenses = facets.licenses.map(([v]) => v).filter((v) => set.has(v));
  }
  const freeOnly = $derived(
    app.filters.licenses.length === FREE_LICENSES.length &&
      FREE_LICENSES.every((l) => app.filters.licenses.includes(l)),
  );
  const sorts: [SortMode, string][] = [
    ['year', t.sortYear],
    ['year-desc', t.sortYearDesc],
    ['dist', t.sortDist],
    ['random', t.sortRandom],
  ];
</script>

<div class="filters" data-testid="filters">
  <input
    class="q"
    type="search"
    placeholder={t.search}
    bind:value={q}
    oninput={() => debounced(() => (app.filters.q = q.trim()))}
    data-testid="search"
  />

  <YearRange value={app.filters.years} histogram={app.histogram} onchange={(v) => (app.filters.years = v)} />

  <label class="check">
    <input
      type="checkbox"
      checked={!!app.filters.area}
      onchange={(e) => app.setAreaOnly(e.currentTarget.checked)}
      data-testid="area-toggle"
    />
    {t.onlyArea}
  </label>
  <label class="check">
    <input type="checkbox" bind:checked={app.filters.unseen} data-testid="unseen-toggle" />
    {t.unseenOnly} <kbd>u</kbd>
  </label>
  <label class="check">
    <input type="checkbox" bind:checked={app.filters.starred} />
    {t.starredOnly}
  </label>

  <label class="field">
    <span>{t.sort}</span>
    <div class="row">
      <select value={app.sort} onchange={(e) => app.setSort(e.currentTarget.value as SortMode)} data-testid="sort">
        {#each sorts as [v, label] (v)}<option value={v}>{label}</option>{/each}
      </select>
      {#if app.sort === 'random'}<button onclick={() => app.reshuffle()}>{t.shuffle}</button>{/if}
    </div>
  </label>

  <label class="field">
    <span>{t.photographer}</span>
    <input
      list="kbhx-creators"
      placeholder={t.anyPhotographer}
      bind:value={creator}
      oninput={() => debounced(() => (app.filters.creator = creator.trim()))}
    />
    <datalist id="kbhx-creators">
      {#each facets.creators.slice(0, 400) as [name, n] (name)}<option value={name}>{n}</option>{/each}
    </datalist>
  </label>

  <label class="field">
    <span>{t.district}</span>
    <select bind:value={app.filters.district}>
      <option value="">{t.anyDistrict}</option>
      {#each facets.districts as [d, n] (d)}<option value={d}>{d} ({n.toLocaleString('da-DK')})</option>{/each}
    </select>
  </label>

  <fieldset class="field">
    <legend>
      {t.license}
      <button class="link" class:active={freeOnly} onclick={() => (app.filters.licenses = [...FREE_LICENSES])}>
        {t.licenseFree}
      </button>
      <button class="link" class:active={!app.filters.licenses.length} onclick={() => (app.filters.licenses = [])}>
        {t.licenseAll}
      </button>
    </legend>
    {#each facets.licenses as [l, n] (l)}
      <label class="check small">
        <input
          type="checkbox"
          checked={app.filters.licenses.includes(l)}
          onchange={(e) => toggleLicense(l, e.currentTarget.checked)}
        />
        <span class="grow">{l || t.licenseEmpty}</span>
        <span class="muted">{n.toLocaleString('da-DK')}</span>
      </label>
    {/each}
  </fieldset>

  <button class="reset" onclick={() => (app.filters = { ...defaultFilters(), area: app.filters.area })}>
    {t.reset}
  </button>
  <p class="help">{t.keyboardHelp}</p>
</div>

<style>
  .filters {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px;
  }
  .q {
    width: 100%;
    font-size: 15px;
    padding: 8px 10px;
  }
  .check {
    display: flex;
    gap: 6px;
    align-items: center;
    font-size: 14px;
    cursor: pointer;
  }
  .check.small {
    font-size: 12px;
  }
  .grow {
    flex: 1;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    border: 0;
    padding: 0;
    margin: 0;
  }
  .field > span,
  legend {
    font-weight: 600;
  }
  legend {
    display: flex;
    gap: 8px;
    align-items: baseline;
    margin-bottom: 4px;
  }
  .row {
    display: flex;
    gap: 6px;
  }
  .row select {
    flex: 1;
  }
  .link.active {
    font-weight: 700;
    text-decoration: none;
  }
  .muted {
    color: var(--muted);
  }
  .help {
    font-size: 11px;
    color: var(--muted);
    margin: 0;
  }
  kbd {
    font-size: 10px;
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 0 3px;
    color: var(--muted);
  }
</style>
