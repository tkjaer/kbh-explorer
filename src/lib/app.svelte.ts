import { untrack } from 'svelte';
import { Catalog } from '../core/catalog.ts';
import {
  applyFilters,
  decadeHistogram,
  defaultFilters,
  sortIndices,
  type BBox,
  type DecadeBucket,
  type Filters,
  type SortMode,
} from '../core/filter.ts';
import { nearest } from '../core/spatial.ts';
import { isWheelMode, type WheelDevice, type WheelMode } from '../core/zoom.ts';
import { defaultViewState, encodeViewState, type MapView, type Route, type ViewState } from '../core/urlState.ts';
import type { CatalogMeta, PhotoRecord } from '../data/types.ts';
import { putSeen, putSetting, setStar, type UserData } from '../user/userStore.ts';

export type UserChangeListener = (recordIndices: number[]) => void;

class AppState {
  route = $state<Route>('explore');
  ready = $state(false);
  catalog = $state.raw<Catalog | null>(null);

  /** Non-reactive user data; `userVersion` signals changes. */
  user: UserData = { seen: new Map(), stars: new Map(), settings: {} };
  seenFlags = new Uint8Array(0);
  starFlags = new Uint8Array(0);
  userVersion = $state(0);
  private userListeners = new Set<UserChangeListener>();
  private seenQueue: [string, number][] = [];
  private seenTimer: ReturnType<typeof setTimeout> | null = null;

  filters = $state<Filters>(defaultFilters());
  sort = $state<SortMode>('year');
  seed = $state(1);
  near = $state.raw<[number, number] | null>(null);
  mapView = $state.raw<MapView | null>(null);
  /** Latest map bounds (any move), used when the area toggle is switched on. */
  mapBounds = $state.raw<BBox | null>(null);

  currentIdx = $state(-1);
  hoverIdx = $state(-1);
  lightbox = $state(false);
  /** Key handler of the open large view (zoom/pan); returns true when it consumed the key. Non-reactive. */
  lightboxKeys: ((key: string) => boolean) | null = null;
  /** What plain scrolling does in the large view (user setting), and the input device last detected. */
  wheelMode = $state<WheelMode>('auto');
  wheelDevice = $state<WheelDevice | null>(null);
  filtersOpen = $state(false);
  /** Feed watches this to scroll a record into view. */
  scrollRequest = $state.raw<{ idx: number; n: number }>({ idx: -1, n: 0 });
  private pendingPhoto: string | null = null;

  /** Filtered + sorted record indices. Seen changes don't re-filter (so photos don't vanish while viewing). */
  results = $derived.by((): Int32Array => {
    const cat = this.catalog;
    if (!cat) return new Int32Array(0);
    const f = $state.snapshot(this.filters) as Filters;
    const mode = this.sort;
    const opts = { mode, seed: this.seed, center: mode === 'dist' ? (this.near ?? this.mapCenter()) : null };
    return untrack(() => sortIndices(cat, applyFilters(cat, f, this.flags()), opts));
  });

  /** record index → position in results, or -1. */
  positions = $derived.by((): Int32Array => {
    const cat = this.catalog;
    const pos = new Int32Array(cat?.size ?? 0).fill(-1);
    this.results.forEach((r, p) => (pos[r] = p));
    return pos;
  });

  /** Histogram for the year slider: all filters except the year range. */
  histogram = $derived.by((): DecadeBucket[] => {
    const cat = this.catalog;
    if (!cat) return [];
    const f = $state.snapshot(this.filters) as Filters;
    return untrack(() => decadeHistogram(cat, applyFilters(cat, f, this.flags(), { ignoreYears: true })));
  });

  seenInResults = $derived.by(() => {
    void this.userVersion;
    let n = 0;
    for (const i of this.results) n += this.seenFlags[i];
    return n;
  });

  current = $derived<PhotoRecord | null>(
    this.catalog && this.currentIdx >= 0 ? this.catalog.records[this.currentIdx] : null,
  );
  currentPos = $derived(this.currentIdx >= 0 ? (this.positions[this.currentIdx] ?? -1) : -1);

  private flags() {
    return { seen: this.seenFlags, starred: this.starFlags };
  }

  private mapCenter(): [number, number] | null {
    const m = untrack(() => this.mapView);
    return m ? [m.lon, m.lat] : null;
  }

  setUserData(d: UserData) {
    this.user = d;
    this.wheelMode = isWheelMode(d.settings.wheelMode) ? d.settings.wheelMode : 'auto';
    this.syncFlags();
  }

  setCatalog(records: PhotoRecord[], meta: CatalogMeta) {
    const cat = new Catalog(records, meta);
    this.seenFlags = new Uint8Array(cat.size);
    this.starFlags = new Uint8Array(cat.size);
    this.currentIdx = -1;
    this.catalog = cat;
    this.syncFlags();
  }

  private syncFlags() {
    const cat = this.catalog;
    if (!cat) {
      this.userVersion++;
      return;
    }
    this.seenFlags.fill(0);
    this.starFlags.fill(0);
    for (const id of this.user.seen.keys()) {
      const i = cat.byId.get(id);
      if (i !== undefined) this.seenFlags[i] = 1;
    }
    for (const id of this.user.stars.keys()) {
      const i = cat.byId.get(id);
      if (i !== undefined) this.starFlags[i] = 1;
    }
    this.userVersion++;
    this.emitUser([]);
  }

  onUserChange(fn: UserChangeListener): () => void {
    this.userListeners.add(fn);
    return () => this.userListeners.delete(fn);
  }

  private emitUser(indices: number[]) {
    for (const fn of this.userListeners) fn(indices);
  }

  markSeen(idx: number) {
    const cat = this.catalog;
    if (!cat || idx < 0 || this.seenFlags[idx]) return;
    const id = cat.records[idx].id;
    const now = Date.now();
    this.seenFlags[idx] = 1;
    this.user.seen.set(id, now);
    this.seenQueue.push([id, now]);
    this.seenTimer ??= setTimeout(() => this.flushSeen(), 1000);
    this.userVersion++;
    this.emitUser([idx]);
  }

  flushSeen() {
    if (this.seenTimer) clearTimeout(this.seenTimer);
    this.seenTimer = null;
    const q = this.seenQueue;
    this.seenQueue = [];
    void putSeen(q);
  }

  toggleStar(idx: number) {
    const cat = this.catalog;
    if (!cat || idx < 0) return;
    const id = cat.records[idx].id;
    const on = !this.starFlags[idx];
    this.starFlags[idx] = on ? 1 : 0;
    if (on) this.user.stars.set(id, Date.now());
    else this.user.stars.delete(id);
    void setStar(id, on ? Date.now() : null);
    this.userVersion++;
    this.emitUser([idx]);
  }

  /** Select a record; optionally scroll the feed to it. */
  select(idx: number, scroll = true) {
    if (idx < 0) return;
    this.currentIdx = idx;
    if (scroll) this.scrollRequest = { idx, n: this.scrollRequest.n + 1 };
    if (this.lightbox) this.markSeen(idx);
  }

  step(delta: number) {
    const res = this.results;
    if (!res.length) return;
    const p = this.currentPos < 0 ? 0 : Math.max(0, Math.min(res.length - 1, this.currentPos + delta));
    this.select(res[p]);
  }

  nearestUnseen() {
    const cat = this.catalog;
    if (!cat) return;
    const cur = this.current;
    const from: [number, number] | null =
      cur?.lon !== undefined && cur.lat !== undefined ? [cur.lon, cur.lat] : this.mapCenter();
    if (!from) return;
    const pos = this.positions;
    const cidx = this.currentIdx;
    const i = nearest(cat, from[0], from[1], (k) => k !== cidx && pos[k] >= 0 && !this.seenFlags[k]);
    if (i >= 0) this.select(i);
  }

  openLightbox() {
    if (this.currentIdx < 0) return;
    this.lightbox = true;
    this.markSeen(this.currentIdx);
  }

  /** Called by the map after user-initiated moves only (never after auto-pans). */
  userMovedMap(bounds: BBox, center: [number, number]) {
    if (this.filters.area) this.filters.area = bounds;
    if (this.sort === 'dist') this.near = center;
  }

  setAreaOnly(on: boolean) {
    this.filters.area = on ? this.mapBounds : null;
  }

  setSort(mode: SortMode) {
    if (mode === 'random') this.seed = Math.floor(Math.random() * 1_000_000) + 1;
    if (mode === 'dist') this.near = this.mapCenter();
    this.sort = mode;
  }

  reshuffle() {
    this.seed = Math.floor(Math.random() * 1_000_000) + 1;
    this.sort = 'random';
  }

  viewState(): ViewState {
    return {
      filters: $state.snapshot(this.filters) as Filters,
      sort: this.sort,
      seed: this.seed,
      near: this.near,
      map: this.mapView,
      photo: this.current?.id ?? null,
    };
  }

  applyViewState(v: ViewState) {
    this.filters = v.filters;
    this.sort = v.sort;
    this.seed = v.seed;
    this.near = v.near;
    if (v.map) this.mapView = v.map;
    this.pendingPhoto = v.photo;
    this.reconcileCurrent();
  }

  /** Keep the current photo valid for the current results (restores the URL's photo once available). */
  reconcileCurrent() {
    const cat = this.catalog;
    const res = this.results;
    if (!cat) return;
    if (this.pendingPhoto) {
      const i = cat.byId.get(this.pendingPhoto);
      this.pendingPhoto = null;
      if (i !== undefined && this.positions[i] >= 0) return this.select(i);
    }
    if (this.currentIdx >= 0 && this.positions[this.currentIdx] >= 0) return this.select(this.currentIdx);
    this.currentIdx = -1;
    if (res.length) this.select(res[0]);
  }

  hash(): string {
    return encodeViewState(this.viewState());
  }

  setWheelMode(mode: WheelMode) {
    this.wheelMode = mode;
    this.user.settings.wheelMode = mode;
    void putSetting('wheelMode', mode);
  }

  saveLastView(hash: string) {
    void putSetting('lastView', hash);
  }
}

export const app = new AppState();
export { defaultViewState };
