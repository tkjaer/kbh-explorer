<script lang="ts">
  import { creditLine, formatDate } from '../core/credit.ts';
  import { availability, licenseKind, licenseUrl } from '../core/license.ts';
  import { ORDER_URL, sourceUrl } from '../data/kbhAdapter.ts';
  import { app } from '../lib/app.svelte.ts';
  import { t } from '../lib/strings.ts';
  import ZoomImage, { fullAllowedHere } from './ZoomImage.svelte';

  const rec = $derived(app.current);
  const credit = $derived(rec ? creditLine(rec) : '');
  const kind = $derived(rec ? licenseKind(rec.license) : 'unknown');
  const avail = $derived(
    rec
      ? availability(rec, { fullAllowed: fullAllowedHere(rec.image.full), catalogHasFull: !!app.catalog?.hasFullInfo })
      : null,
  );
  const starred = $derived(app.userVersion >= 0 && app.starFlags[app.currentIdx] === 1);
  let copied = $state(false);

  async function copy() {
    await navigator.clipboard?.writeText(credit);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

{#if rec && app.lightbox}
  <div class="lb" role="dialog" aria-modal="true" aria-label={rec.title} data-testid="lightbox">
    <div class="stage">
      {#key rec.id}
        <ZoomImage {rec} onBackground={() => (app.lightbox = false)} />
      {/key}
      <button class="nav prev" aria-label={t.prev} onclick={() => app.step(-1)}>‹</button>
      <button class="nav next" aria-label={t.next} onclick={() => app.step(1)}>›</button>
    </div>
    <aside class="info">
      <div class="top">
        <button
          class="star"
          class:on={starred}
          aria-pressed={starred}
          onclick={() => app.toggleStar(app.currentIdx)}
          title={starred ? t.unstar : t.star}
        >
          {starred ? '★' : '☆'}
        </button>
        <button class="close" onclick={() => (app.lightbox = false)} aria-label={t.close}>✕</button>
      </div>
      <h2>{rec.title}</h2>
      <p class="date">{formatDate(rec) || t.undated}</p>
      <a class="orig" href={sourceUrl(rec)} target="_blank" rel="noopener" data-testid="source-link">
        {t.viewOriginal} ↗
      </a>

      <div class="credit">
        <div class="label">{t.credit}</div>
        <p data-testid="credit">{credit}</p>
        <button class="small" onclick={copy}>{copied ? t.copied : t.copyCredit}</button>
      </div>

      <div class="lic {kind}">
        <a href={licenseUrl(rec.license)} target="_blank" rel="noopener">{rec.license || t.licenseEmpty}</a>
        {#if rec.copyright}<span> · © {rec.copyright}</span>{/if}
        <p>
          {t.licenseNotes[kind]}
          <a href="https://kbhbilleder.dk/rettigheder-og-brug" target="_blank" rel="noopener">{t.rightsLink}</a>
        </p>
      </div>

      {#if avail}
        <div class="avail" data-testid="availability" data-kind={avail.kind}>
          <div class="label">{t.availability}</div>
          {#if avail.kind === 'download'}
            <p>
              <span aria-hidden="true">⬇</span>
              <a href={sourceUrl(rec)} target="_blank" rel="noopener">{t.downloadFull(avail.size)} ↗</a>
            </p>
            {#if avail.nonCommercial}<p class="cond">{t.downloadNonCommercial}</p>{/if}
            {#if avail.reimport}
              <p class="note">
                {t.downloadReduced}
                <a href="#/import" onclick={() => (app.lightbox = false)}>{t.downloadReimport}</a>.
              </p>
            {:else if avail.reduced}
              <p class="note">{t.downloadReducedCap}</p>
            {/if}
          {:else if avail.kind === 'order'}
            <p>{t.orderUnavailable}</p>
            <p>
              <a href={ORDER_URL} target="_blank" rel="noopener">{t.orderLink} ↗</a>
              · <a href={sourceUrl(rec)} target="_blank" rel="noopener">{t.assetPage} ↗</a>
            </p>
          {:else}
            <p><a href={sourceUrl(rec)} target="_blank" rel="noopener">{t.availabilityUnknown} ↗</a></p>
          {/if}
        </div>
      {/if}

      {#if rec.desc}<p class="desc">{rec.desc}</p>{/if}

      <dl>
        {#each rec.creators as c (c.name)}
          <dt>{c.role ?? 'Ophav'}</dt>
          <dd>{c.name}</dd>
        {/each}
        <dt>Institution</dt>
        <dd>{rec.institution}</dd>
        {#if rec.material}<dt>Material</dt>
          <dd>{rec.material}</dd>{/if}
        {#if rec.street || rec.place || rec.district}
          <dt>Place</dt>
          <dd>{[rec.street, rec.place, rec.district].filter(Boolean).join(', ')}</dd>
        {/if}
        {#if rec.lat !== undefined}
          <dt>Location</dt>
          <dd>{rec.lat.toFixed(5)}, {rec.lon?.toFixed(5)}{rec.approx ? ` (${t.approx})` : ''}</dd>
        {/if}
        {#if rec.heading !== undefined}<dt>{t.heading}</dt>
          <dd>{rec.heading}°</dd>{/if}
        <dt>ID</dt>
        <dd>{rec.id}</dd>
      </dl>
      {#if rec.tags.length}
        <div class="tags">
          {#each rec.tags as tag (tag)}
            <button class="tag" onclick={() => ((app.filters.q = tag), (app.lightbox = false))}>{tag}</button>
          {/each}
        </div>
      {/if}
      <p class="help">{t.keyboardHelp}</p>
    </aside>
  </div>
{/if}

<style>
  .lb {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    grid-template-columns: 1fr minmax(300px, 380px);
    background: rgb(10 10 12 / 0.94);
    color: #eee;
  }
  .stage {
    position: relative;
    min-height: 0;
    overflow: hidden;
  }
  .nav {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    font-size: 48px;
    background: rgb(0 0 0 / 0.3);
    color: #fff;
    border: 0;
    width: 48px;
    height: 80px;
    cursor: pointer;
    border-radius: 6px;
  }
  .prev {
    left: 8px;
  }
  .next {
    right: 8px;
  }
  .info {
    position: relative;
    overflow-y: auto;
    background: #1b1c1f;
    padding: 16px 18px;
    font-size: 14px;
  }
  .top {
    display: flex;
    justify-content: space-between;
  }
  .star,
  .close {
    all: unset;
    cursor: pointer;
    font-size: 24px;
    color: #aaa;
  }
  .star.on {
    color: var(--star);
  }
  h2 {
    margin: 8px 0 2px;
    font-size: 20px;
  }
  .date {
    margin: 0 0 12px;
    color: #aaa;
  }
  .orig {
    display: block;
    text-align: center;
    background: var(--accent);
    color: #fff;
    padding: 10px;
    border-radius: 8px;
    font-weight: 600;
    text-decoration: none;
  }
  .credit {
    margin: 14px 0;
    padding: 10px;
    border: 1px solid #333;
    border-radius: 8px;
  }
  .credit p {
    margin: 4px 0 8px;
  }
  .label {
    font-size: 11px;
    text-transform: uppercase;
    color: #888;
  }
  .lic p {
    font-size: 12px;
    color: #aaa;
  }
  .lic a {
    color: #9cf;
  }
  .lic.protected > a {
    color: #f99;
  }
  .avail {
    margin: 12px 0;
    padding: 8px 10px;
    border-left: 3px solid #3a3d44;
    font-size: 13px;
  }
  .avail p {
    margin: 4px 0;
  }
  .avail a {
    color: #9cf;
  }
  .avail .cond {
    color: #fc9;
    font-size: 12px;
  }
  .avail .note {
    color: #aaa;
    font-size: 12px;
  }
  .desc {
    white-space: pre-line;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    font-size: 13px;
  }
  dt {
    color: #888;
  }
  dd {
    margin: 0;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .tag {
    font-size: 12px;
    background: #2a2c31;
    color: #ddd;
    border: 0;
    border-radius: 12px;
    padding: 3px 9px;
    cursor: pointer;
  }
  .small {
    font-size: 12px;
    background: #2a2c31;
    color: #ddd;
    border-color: #444;
  }
  .help {
    font-size: 11px;
    color: #777;
    margin-top: 16px;
  }
  @media (max-width: 800px) {
    .lb {
      grid-template-columns: 1fr;
      grid-template-rows: 60vh auto;
      overflow-y: auto;
    }
    .info {
      overflow: visible;
    }
  }
</style>
