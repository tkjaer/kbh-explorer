export const LICENSE_PD = 'Ikke beskyttet af ophavsret - Public Domain';
export const LICENSE_NO_KNOWN = 'Ingen kendte rettigheder';
export const LICENSE_PROTECTED = 'Beskyttet af ophavsret';

/** "Free to use" preset: public domain, no known rights, and CC-BY (attribution required). */
export const FREE_LICENSES = [LICENSE_PD, LICENSE_NO_KNOWN, 'CC-BY'];

export type LicenseKind = 'free' | 'cc-nc' | 'protected' | 'unknown';

export function licenseKind(license: string): LicenseKind {
  if (FREE_LICENSES.includes(license)) return 'free';
  if (/^CC-BY-NC/.test(license)) return 'cc-nc';
  if (license === LICENSE_PROTECTED) return 'protected';
  return 'unknown';
}

const CC_DEEDS: Record<string, string> = {
  'CC-BY': 'https://creativecommons.org/licenses/by/4.0/',
  'CC-BY-NC-SA': 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
  'CC-BY-NC-ND': 'https://creativecommons.org/licenses/by-nc-nd/4.0/',
};

export function licenseUrl(license: string): string {
  return CC_DEEDS[license] ?? 'https://kbhbilleder.dk/rettigheder-og-brug';
}

/** Finer licence category, used to describe what the source offers for a photo. */
export type LicenseCategory = 'public-domain' | 'no-known-rights' | 'cc-by' | 'cc-by-nc' | 'protected' | 'unknown';

export function licenseCategory(license: string): LicenseCategory {
  const l = license.trim();
  if (l === LICENSE_PD) return 'public-domain';
  if (l === LICENSE_NO_KNOWN) return 'no-known-rights';
  if (l === LICENSE_PROTECTED) return 'protected';
  if (/^CC-BY-NC(-|$)/.test(l)) return 'cc-by-nc';
  if (/^CC-BY(-|$)/.test(l)) return 'cc-by';
  return 'unknown';
}

/**
 * What kbhbilleder.dk offers for a photo, as far as we can tell from the catalog:
 *  - `download`: free licence; the asset page has a download button (full size when known).
 *  - `order`: protected; no download, higher resolution can be ordered from the archive.
 *  - `unknown`: no licence stated; we claim nothing and just point to the asset page.
 */
export type Availability =
  | {
      kind: 'download';
      /** Full-resolution pixel size, when the catalog knows it. */
      size?: { w: number; h: number };
      /** CC BY-NC-*: non-commercial use only. */
      nonCommercial: boolean;
      /** The large view shows less than the full resolution. */
      reduced: boolean;
      /** The catalog predates full-resolution info; re-importing enables full-resolution zoom. */
      reimport: boolean;
    }
  | { kind: 'order' }
  | { kind: 'unknown' };

export function availability(
  rec: { license: string; image: { full?: { w: number; h: number } } },
  opts: { fullAllowed: boolean; catalogHasFull: boolean },
): Availability {
  const cat = licenseCategory(rec.license);
  if (cat === 'protected') return { kind: 'order' };
  if (cat === 'unknown') return { kind: 'unknown' };
  const size = rec.image.full;
  const reimport = !size && !opts.catalogHasFull;
  return {
    kind: 'download',
    size,
    nonCommercial: cat === 'cc-by-nc',
    reduced: reimport || (!!size && !opts.fullAllowed),
    reimport,
  };
}
