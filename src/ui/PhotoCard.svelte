<script lang="ts">
  import type { Action } from 'svelte/action';
  import { knownCreators, formatDate } from '../core/credit.ts';
  import { licenseCategory, licenseKind } from '../core/license.ts';
  import { thumbUrl } from '../data/kbhAdapter.ts';
  import type { PhotoRecord } from '../data/types.ts';
  import { app } from '../lib/app.svelte.ts';
  import { t } from '../lib/strings.ts';

  interface Props {
    rec: PhotoRecord;
    idx: number;
    top: number;
    left: number;
    width: number;
    imgHeight: number;
    height: number;
    seen: boolean;
    starred: boolean;
    observe: Action<HTMLElement, string>;
  }
  let { rec, idx, top, left, width, imgHeight, height, seen, starred, observe }: Props = $props();

  const date = $derived(formatDate(rec) || t.undated);
  const who = $derived(knownCreators(rec).join(', ') || t.unknownPhotographer);
  const kind = $derived(licenseKind(rec.license));
  const category = $derived(licenseCategory(rec.license));
  const downloadTip = $derived(
    category === 'protected' || category === 'unknown' ? '' : t.badgeDownload(rec.image.full, category === 'cc-by-nc'),
  );

  function open() {
    app.select(idx, false);
    app.openLightbox();
  }
</script>

<article
  class="card"
  class:seen
  class:current={app.currentIdx === idx}
  class:hover={app.hoverIdx === idx}
  style:top="{top}px"
  style:left="{left}px"
  style:width="{width}px"
  style:height="{height}px"
  data-id={rec.id}
  use:observe={rec.id}
  onmouseenter={() => (app.hoverIdx = idx)}
  onmouseleave={() => app.hoverIdx === idx && (app.hoverIdx = -1)}
>
  <button class="img" style:height="{imgHeight}px" onclick={open} aria-label={rec.title} tabindex="-1">
    <img src={thumbUrl(rec.image)} alt={rec.title} loading="lazy" decoding="async" />
  </button>
  <div class="meta">
    <div class="row">
      <h3 title={rec.title}>{rec.title}</h3>
      <button
        class="star"
        class:on={starred}
        title={starred ? t.unstar : t.star}
        aria-label={starred ? t.unstar : t.star}
        aria-pressed={starred}
        onclick={() => app.toggleStar(idx)}
      >
        {starred ? '★' : '☆'}
      </button>
    </div>
    <div class="sub">
      <span class="date">{date}</span> · <span title={who}>{who}</span>
    </div>
    <div class="sub small">
      <span class="lic {kind}" title={rec.license}>{rec.license || t.licenseEmpty}</span>
      {#if downloadTip}<span
          class="dl"
          role="img"
          title={downloadTip}
          aria-label={downloadTip}
          data-testid="download-badge"
        >
          ⬇
        </span>{/if}
      <span>{rec.institution}</span>
      {#if rec.lat === undefined}<span class="muted">· {t.noLocation}</span>{/if}
      {#if seen}<span class="seen-badge">✓ {t.seen}</span>{/if}
    </div>
  </div>
</article>

<style>
  .card {
    position: absolute;
    display: flex;
    flex-direction: column;
    background: var(--card);
    border-radius: 10px;
    overflow: hidden;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
    outline: 3px solid transparent;
    transition:
      opacity 0.3s,
      outline-color 0.15s;
  }
  .card.seen {
    opacity: 0.5;
  }
  .card.seen:hover,
  .card.current {
    opacity: 1;
  }
  .card.current {
    outline-color: var(--accent);
  }
  .card.hover {
    outline-color: var(--hover);
  }
  .img {
    all: unset;
    cursor: zoom-in;
    display: block;
    background: #222;
  }
  .img img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .meta {
    padding: 8px 12px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h3 {
    margin: 0;
    font-size: 15px;
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sub {
    font-size: 13px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .small {
    font-size: 12px;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .star {
    all: unset;
    cursor: pointer;
    font-size: 20px;
    line-height: 1;
    color: var(--muted);
    padding: 0 2px;
  }
  .star.on {
    color: var(--star);
  }
  .seen-badge {
    margin-left: auto;
    color: var(--seen);
  }
  .muted {
    color: var(--muted);
  }
  .dl {
    color: var(--muted);
    opacity: 0.7;
    cursor: help;
  }
</style>
