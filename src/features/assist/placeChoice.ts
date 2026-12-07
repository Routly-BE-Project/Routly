import type { PlaceSuggestion } from '@/services/types';

/** How many matches to offer as chips when the name is ambiguous. */
export const MAX_CHOICES = 3;

export type PlaceChoice =
  | { kind: 'pick'; place: PlaceSuggestion }
  | { kind: 'choose'; options: PlaceSuggestion[] }
  | { kind: 'none' };

/** "Shivajinagar Metro Station" → "shivajinagarmetrostation" (case, accents, spaces, punctuation out). */
const norm = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/** The place part of an AI Mode search string: "Swargate, Pune" → "swargate". */
const placeKey = (searchText: string) => norm(searchText.split(',')[0] ?? searchText);

/**
 * Picks the Places match for an AI Mode destination, or asks. Picks when only one
 * suggestion came back, when the top one is named exactly as asked, or when exactly one
 * of the top 3 starts with the asked name. Otherwise the top 3 are offered as choices
 * (a misspelling, or several places with similar names), never a guess.
 */
export function choosePlace(searchText: string, suggestions: PlaceSuggestion[]): PlaceChoice {
  const top = suggestions.slice(0, MAX_CHOICES);
  const [first] = top;
  if (!first) return { kind: 'none' };
  if (top.length === 1) return { kind: 'pick', place: first };
  const key = placeKey(searchText);
  if (key && norm(first.primary) === key) return { kind: 'pick', place: first };
  const named = key ? top.filter((s) => norm(s.primary).startsWith(key)) : [];
  if (named.length === 1 && named[0]) return { kind: 'pick', place: named[0] };
  return { kind: 'choose', options: top };
}
