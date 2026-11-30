/**
 * Normalized, source-agnostic photo record. Everything the app renders comes from this type;
 * the source-specific format (kbhbilleder.dk Elasticsearch hits) is handled in kbhAdapter.ts only.
 */
export interface PhotoRecord {
  /** Globally unique id, e.g. "kbharkiv-247231". */
  id: string;
  /** Source collection key, e.g. "kbharkiv". */
  pool: string;
  /** Human-readable institution name, e.g. "Københavns Stadsarkiv". */
  institution: string;
  lat?: number;
  lon?: number;
  /** Location is marked as approximate by the source. */
  approx?: boolean;
  /** Camera direction in degrees (0 = north, clockwise). */
  heading?: number;
  title: string;
  /** Trimmed description; the full text lives at the source. */
  desc?: string;
  year?: number;
  /** End year when the dating is a range. */
  yearTo?: number;
  month?: number;
  day?: number;
  estimated?: boolean;
  creators: Creator[];
  license: string;
  copyright?: string;
  material?: string;
  district?: string;
  street?: string;
  place?: string;
  tags: string[];
  image: PhotoImage;
  /** ISO timestamp of the last source modification (for future incremental refresh). */
  modified?: string;
}

export interface Creator {
  name: string;
  role?: string;
}

/**
 * Compact image reference; turn it into URLs with `thumbUrl`/`largeUrl` from kbhAdapter.ts.
 * The app only ever hotlinks these images, never copies them.
 */
export interface PhotoImage {
  /** Opaque source key for the image file. */
  key: string;
  /** Opaque name of the best available large version (watermarked when the photo is protected). */
  large: string;
  /** Thumbnail pixel size, used for layout before the image loads. */
  w: number;
  h: number;
  /**
   * Pixel size of the full-resolution version, when the source offers it publicly (free licenses only;
   * protected photos only have a ~2000 px watermarked version). Absent in catalogs imported before v0.2.
   */
  full?: { w: number; h: number };
}

export interface CatalogMeta {
  source: string;
  fetchedAt: string;
  count: number;
  /** Total reported by the source at fetch time. */
  sourceTotal?: number;
  /** Max `modified` among records. */
  maxModified?: string;
}

/** Envelope used for catalog files (bookmarklet download) and the committed sample. */
export interface CatalogFile {
  format: 'kbh-explorer-catalog';
  version: 1;
  meta: CatalogMeta;
  records: PhotoRecord[];
}
