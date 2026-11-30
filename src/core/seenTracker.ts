export const SEEN_VISIBLE_FRACTION = 0.6;
export const SEEN_DWELL_MS = 1500;

interface Timers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

/** Marks an item as seen once it has stayed sufficiently visible for the dwell time. */
export class DwellTracker {
  private pending = new Map<string, unknown>();

  constructor(
    private onSeen: (id: string) => void,
    private dwellMs = SEEN_DWELL_MS,
    private threshold = SEEN_VISIBLE_FRACTION,
    private timers: Timers = defaultTimers,
  ) {}

  update(id: string, fraction: number): void {
    const visible = fraction >= this.threshold;
    const handle = this.pending.get(id);
    if (visible && handle === undefined) {
      this.pending.set(
        id,
        this.timers.set(() => {
          this.pending.delete(id);
          this.onSeen(id);
        }, this.dwellMs),
      );
    } else if (!visible && handle !== undefined) {
      this.timers.clear(handle);
      this.pending.delete(id);
    }
  }

  remove(id: string): void {
    this.update(id, 0);
  }

  clear(): void {
    for (const h of this.pending.values()) this.timers.clear(h);
    this.pending.clear();
  }
}

/**
 * Fraction of an element that is visible. For elements taller than the viewport, the fraction is relative to
 * the viewport height so very tall photos can still count as seen.
 */
export function visibleFraction(visibleHeight: number, elementHeight: number, viewportHeight: number): number {
  const denom = Math.min(elementHeight, viewportHeight);
  return denom > 0 ? Math.min(1, visibleHeight / denom) : 0;
}
