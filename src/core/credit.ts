import type { PhotoRecord } from '../data/types.ts';
import { LICENSE_PROTECTED } from './license.ts';

const MONTHS = [
  'januar',
  'februar',
  'marts',
  'april',
  'maj',
  'juni',
  'juli',
  'august',
  'september',
  'oktober',
  'november',
  'december',
];
const UNKNOWN = new Set(['ukendt', 'ingen kendt', 'ukendt fotograf', 'fotograf ukendt']);

/** Human-readable dating, e.g. "14. april 1953", "ca. 1902–1917", "1912". Empty string when undated. */
export function formatDate(r: Pick<PhotoRecord, 'year' | 'yearTo' | 'month' | 'day' | 'estimated'>): string {
  if (r.year === undefined) return '';
  let s: string;
  if (r.yearTo !== undefined) s = `${r.year}–${r.yearTo}`;
  else if (r.month && r.day) s = `${r.day}. ${MONTHS[r.month - 1]} ${r.year}`;
  else if (r.month) s = `${MONTHS[r.month - 1]} ${r.year}`;
  else s = String(r.year);
  return r.estimated ? `ca. ${s}` : s;
}

export function knownCreators(r: Pick<PhotoRecord, 'creators'>): string[] {
  return r.creators.map((c) => c.name).filter((n) => !UNKNOWN.has(n.toLowerCase()));
}

/**
 * Credit line following https://kbhbilleder.dk/kreditering:
 *   free:      "Motiv, datering. Fotograf: Navn, Institution"
 *   protected: "Motiv, datering. Fotograf: © Navn/Forvalter. Institution"
 *   unknown photographer: "Fotograf ukendt"
 */
export function creditLine(r: PhotoRecord): string {
  const motive = [r.title, formatDate(r)].filter(Boolean).join(', ');
  const names = knownCreators(r);
  const role = r.creators.find((c) => names.includes(c.name))?.role ?? r.creators[0]?.role ?? 'Fotograf';
  const isProtected = r.license === LICENSE_PROTECTED;
  const manager = r.copyright && !names.includes(r.copyright) ? r.copyright : undefined;
  let who: string;
  if (!names.length) {
    who = `${role} ukendt`;
    if (isProtected && manager) who += ` (© ${manager})`;
  } else if (isProtected) {
    who = `${role}: © ${names.join(', ')}${manager ? `/${manager}` : ''}`;
  } else {
    who = `${role}: ${names.join(', ')}`;
  }
  return isProtected ? `${motive}. ${who}. ${r.institution}` : `${motive}. ${who}, ${r.institution}`;
}
