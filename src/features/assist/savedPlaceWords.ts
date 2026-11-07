/**
 * Words that mean one of the rider's saved places (English, Hinglish, Devanagari).
 * Close mode never sends or resolves saved places (anyone can hold a locked phone),
 * so these are caught before a Places search would turn "ghar" into some shop.
 */
const SAVED_PLACE_WORDS = [
  'home',
  'my home',
  'ghar',
  'ghari',
  'work',
  'office',
  'my office',
  'kaam',
  'college',
  'clg',
  'घर',
  'घरी',
  'ऑफिस',
  'ऑफ़िस',
  'दफ्तर',
  'कॉलेज',
  'काम',
].map((w) => w.normalize('NFC'));

/** Letters, combining marks (Devanagari vowel signs) and digits: anything else separates words. */
const WORD_CHAR = String.raw`[\p{L}\p{M}\p{N}]`;
const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ANY_WORD = new RegExp(
  `(^|[^\\p{L}\\p{M}\\p{N}])(${SAVED_PLACE_WORDS.map(escape).join('|')})(?!${WORD_CHAR})`,
  'iu',
);

/** The rider said a saved-place word anywhere: "mujhe ghar jaana hai", "मुझे घर जाना है". */
export function mentionsSavedPlace(text: string): boolean {
  return ANY_WORD.test(text.normalize('NFC'));
}

/** A destination that is only a saved-place word: "Home", "ghar, Pune", "ऑफिस". */
export function isSavedPlaceName(searchText: string): boolean {
  const place = (searchText.split(',')[0] ?? '').normalize('NFC').trim().toLowerCase();
  return SAVED_PLACE_WORDS.includes(place);
}
