<script lang="ts">
  import {
    Map as MLMap,
    NavigationControl,
    setWorkerUrl,
    type GeoJSONSource,
    type StyleSpecification,
  } from 'maplibre-gl';
  import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
  import type { Feature } from 'geojson';
  import { onMount, untrack } from 'svelte';
  import { formatDate } from '../core/credit.ts';
  import type { BBox } from '../core/filter.ts';
  import { thumbUrl } from '../data/kbhAdapter.ts';
  import type { PhotoRecord } from '../data/types.ts';
  import { app } from '../lib/app.svelte.ts';
  import { t } from '../lib/strings.ts';

  // MapLibre locates its worker relative to its own module URL, which breaks once bundled.
  setWorkerUrl(workerUrl);

  const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
  const FALLBACK_STYLE: StyleSpecification = {
    version: 8,
    sources: {},
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8e6e1' } }],
  };
  const DEFAULT_VIEW = { lon: 12.5683, lat: 55.6761, zoom: 12 };
  /** Marks programmatic moves so they never update the area filter. */
  const AUTO = { kbhxAuto: true };
  const COLORS = { unseen: '#1e6fd9', seen: '#9aa0a6', star: '#f2a900', hover: '#e8336d', current: '#ff5a1f' };

  let container: HTMLDivElement;
  let map: MLMap | null = null;
  let loaded = $state(false);
  let tip = $state<{ x: number; y: number; rec: PhotoRecord; flip: boolean } | null>(null);
  let onMapCount = $state(0);

  async function loadStyle(): Promise<StyleSpecification | string> {
    try {
      const r = await fetch(STYLE_URL, { signal: AbortSignal.timeout(8000) });
      if (r.ok) return (await r.json()) as StyleSpecification;
    } catch {
      /* offline or blocked: fall back to a blank background */
    }
    return FALLBACK_STYLE;
  }

  function bbox(m: MLMap): BBox {
    const b = m.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }

  function cone(lon: number, lat: number, heading: number, zoom: number) {
    const metersPerPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
    const r = 70 * metersPerPx;
    const pts: [number, number][] = [[lon, lat]];
    for (let a = heading - 30; a <= heading + 30; a += 5) {
      const b = (a * Math.PI) / 180;
      pts.push([
        lon + (r * Math.sin(b)) / (111320 * Math.cos((lat * Math.PI) / 180)),
        lat + (r * Math.cos(b)) / 111320,
      ]);
    }
    pts.push([lon, lat]);
    return pts;
  }

  function renderCurrent(m: MLMap, rec: PhotoRecord | null) {
    const src = m.getSource('current') as GeoJSONSource | undefined;
    if (!src) return;
    const features: Feature[] = [];
    if (rec?.lat !== undefined && rec.lon !== undefined) {
      if (rec.heading !== undefined) {
        features.push({
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [cone(rec.lon, rec.lat, rec.heading, m.getZoom())] },
        });
      }
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [rec.lon, rec.lat] } });
    }
    src.setData({ type: 'FeatureCollection', features });
  }

  let dataTimer: ReturnType<typeof setTimeout> | null = null;
  let lastKey = '';
  /** Bumped when user data is replaced wholesale, forcing a rebuild. */
  let dataVersion = 0;
  function scheduleData() {
    if (dataTimer) clearTimeout(dataTimer);
    dataTimer = setTimeout(() => {
      dataTimer = null;
      const m = map;
      const cat = app.catalog;
      const src = m?.getSource('photos') as GeoJSONSource | undefined;
      if (!m || !src) return;
      // Sorting changes order but not membership: skip rebuilding the (large) GeoJSON then.
      let sum = 0;
      let xor = 0;
      for (const i of app.results) {
        sum = (sum + i) % 2_147_483_647;
        xor ^= Math.imul(i + 1, 2654435761);
      }
      const key = `${cat?.size ?? 0}:${app.results.length}:${sum}:${xor}:${dataVersion}`;
      if (key === lastKey) return;
      lastKey = key;
      const features: Feature[] = [];
      if (cat) {
        const recs = cat.records;
        for (const i of app.results) {
          const r = recs[i];
          if (r.lat === undefined || r.lon === undefined) continue;
          features.push({
            type: 'Feature',
            id: i,
            geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
            properties: { s: app.seenFlags[i], st: app.starFlags[i] },
          });
        }
      }
      onMapCount = features.length;
      src.setData({ type: 'FeatureCollection', features });
    }, 150);
  }

  function addLayers(m: MLMap) {
    m.addSource('photos', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addSource('current', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const seen = ['boolean', ['coalesce', ['feature-state', 's'], ['==', ['get', 's'], 1]]];
    const star = ['boolean', ['coalesce', ['feature-state', 'st'], ['==', ['get', 'st'], 1]]];
    const hover = ['boolean', ['feature-state', 'hover'], false];
    m.addLayer({
      id: 'photos',
      type: 'circle',
      source: 'photos',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 14, 4, 17, 7],
        // @ts-expect-error expression arrays are validated at runtime
        'circle-color': ['case', hover, COLORS.hover, star, COLORS.star, seen, COLORS.seen, COLORS.unseen],
        'circle-stroke-color': '#fff',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 0, 15, 1],
        // @ts-expect-error expression arrays are validated at runtime
        'circle-opacity': ['case', seen, 0.6, 0.9],
      },
    });
    m.addLayer({
      id: 'cone',
      type: 'fill',
      source: 'current',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': COLORS.current, 'fill-opacity': 0.25 },
    });
    m.addLayer({
      id: 'current',
      type: 'circle',
      source: 'current',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 8,
        'circle-color': COLORS.current,
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 2,
      },
    });
  }

  let hoverFeature = -1;
  function setHoverState(m: MLMap, idx: number) {
    if (hoverFeature === idx || !m.getSource('photos')) return;
    if (hoverFeature >= 0) m.setFeatureState({ source: 'photos', id: hoverFeature }, { hover: false });
    hoverFeature = idx;
    if (idx >= 0) m.setFeatureState({ source: 'photos', id: idx }, { hover: true });
  }

  onMount(() => {
    let disposed = false;
    let offUser = () => {};
    void loadStyle().then((style) => {
      if (disposed) return;
      const v = untrack(() => app.mapView) ?? DEFAULT_VIEW;
      const m = new MLMap({
        container,
        style,
        center: [v.lon, v.lat],
        zoom: v.zoom,
        maxZoom: 19,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: {
          compact: true,
          customAttribution:
            'Photos: <a href="https://kbhbilleder.dk" target="_blank" rel="noopener">kbhbilleder.dk</a>',
        },
      });
      map = m;
      // Exposed for e2e tests and debugging.
      (window as unknown as { __kbhxMap?: MLMap }).__kbhxMap = m;
      m.addControl(new NavigationControl({ showCompass: false }), 'top-right');
      m.touchZoomRotate.disableRotation();
      m.on('load', () => {
        addLayers(m);
        m.once('idle', () => {
          // On small screens keep the attribution collapsed behind its (i) button.
          if (container.clientWidth < 500) {
            container.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
          }
        });
        app.mapBounds = bbox(m);
        if (!app.mapView) app.mapView = DEFAULT_VIEW;
        loaded = true;
        scheduleData();
        renderCurrent(m, app.current);
      });
      m.on('moveend', (e) => {
        const c = m.getCenter();
        app.mapBounds = bbox(m);
        app.mapView = { lon: c.lng, lat: c.lat, zoom: m.getZoom() };
        if (!(e as unknown as { kbhxAuto?: boolean }).kbhxAuto) app.userMovedMap(bbox(m), [c.lng, c.lat]);
      });
      m.on('zoomend', () => renderCurrent(m, app.current));
      m.on('mousemove', 'photos', (e) => {
        const f = e.features?.[0];
        const cat = app.catalog;
        if (!f || typeof f.id !== 'number' || !cat) return;
        m.getCanvas().style.cursor = 'pointer';
        app.hoverIdx = f.id;
        tip = { x: e.point.x, y: e.point.y, rec: cat.records[f.id], flip: e.point.x > container.clientWidth - 240 };
      });
      m.on('mouseleave', 'photos', () => {
        m.getCanvas().style.cursor = '';
        app.hoverIdx = -1;
        tip = null;
      });
      m.on('click', 'photos', (e) => {
        const f = e.features?.[0];
        if (f && typeof f.id === 'number') app.select(f.id, true);
      });
      offUser = app.onUserChange((indices) => {
        if (!m.getSource('photos')) return;
        if (!indices.length) {
          m.removeFeatureState({ source: 'photos' });
          hoverFeature = -1;
          dataVersion++;
          return scheduleData();
        }
        for (const i of indices) {
          m.setFeatureState({ source: 'photos', id: i }, { s: app.seenFlags[i] === 1, st: app.starFlags[i] === 1 });
        }
      });
    });
    const ro = new ResizeObserver(() => map?.resize());
    ro.observe(container);
    return () => {
      disposed = true;
      offUser();
      ro.disconnect();
      map?.remove();
      map = null;
    };
  });

  $effect(() => {
    void app.results;
    if (loaded) untrack(scheduleData);
  });

  $effect(() => {
    const rec = app.current;
    const m = map;
    if (!loaded || !m) return;
    untrack(() => {
      renderCurrent(m, rec);
      if (rec?.lat === undefined || rec.lon === undefined) return;
      const [w, s, e, n] = bbox(m);
      const mx = (e - w) * 0.15;
      const my = (n - s) * 0.15;
      if (rec.lon < w + mx || rec.lon > e - mx || rec.lat < s + my || rec.lat > n - my) {
        m.easeTo({ center: [rec.lon, rec.lat], duration: 350 }, AUTO);
      }
    });
  });

  $effect(() => {
    const idx = app.hoverIdx;
    if (loaded && map) setHoverState(map, idx);
  });

  // External view changes (hashchange / back button).
  $effect(() => {
    const v = app.mapView;
    const m = map;
    if (!loaded || !m || !v) return;
    const c = m.getCenter();
    if (Math.abs(c.lng - v.lon) > 1e-5 || Math.abs(c.lat - v.lat) > 1e-5 || Math.abs(m.getZoom() - v.zoom) > 0.01) {
      m.jumpTo({ center: [v.lon, v.lat], zoom: v.zoom }, AUTO);
    }
  });
</script>

<div class="map-wrap">
  <div class="map" bind:this={container} data-testid="map"></div>
  {#if loaded}
    <div class="count">{t.mapPhotos(onMapCount)}</div>
  {/if}
  {#if tip}
    <div class="tip" class:flip={tip.flip} style:left="{tip.x}px" style:top="{tip.y}px" data-testid="map-tooltip">
      <img src={thumbUrl(tip.rec.image)} alt="" />
      <div class="tip-title">{tip.rec.title}</div>
      <div class="tip-sub">{formatDate(tip.rec) || t.undated}</div>
    </div>
  {/if}
</div>

<style>
  .map-wrap {
    position: relative;
    height: 100%;
    width: 100%;
  }
  .map {
    position: absolute;
    inset: 0;
  }
  .count {
    position: absolute;
    left: 8px;
    top: 8px;
    background: rgb(255 255 255 / 0.85);
    border-radius: 4px;
    padding: 2px 6px;
    font-size: 12px;
    pointer-events: none;
  }
  .tip {
    position: absolute;
    transform: translate(14px, -50%);
    width: 210px;
    background: #fff;
    border-radius: 8px;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
    padding: 6px;
    pointer-events: none;
    z-index: 5;
  }
  .tip.flip {
    transform: translate(calc(-100% - 14px), -50%);
  }
  .tip img {
    width: 100%;
    max-height: 200px;
    object-fit: contain;
    background: #222;
    display: block;
    border-radius: 4px;
  }
  .tip-title {
    font-size: 13px;
    font-weight: 600;
    margin-top: 4px;
    color: #111;
  }
  .tip-sub {
    font-size: 12px;
    color: #555;
  }
</style>
