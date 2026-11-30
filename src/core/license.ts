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
