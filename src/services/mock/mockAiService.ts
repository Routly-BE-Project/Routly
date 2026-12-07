import type { AiService, Priority } from '../types';

const priorityPatterns: [RegExp, Priority][] = [
  [/\b(quickest|fastest)\b/i, 'fastest'],
  [/\bcheapest\b/i, 'cheapest'],
  [/\bleast walking\b/i, 'walking'],
  [/\bfewest transfers\b/i, 'transfers'],
];

/** Capitalises each word: "pune station" → "Pune Station". */
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** "FC Road then Deccan then Swargate" → ["FC Road", "Deccan", "Swargate"]. */
const thenParts = (text: string) =>
  text
    .split(/\s+(?:then|phir|fir|aur phir)\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);

/** "Swargate via Deccan" / "to Swargate via Deccan and FC Road" → stops after "via". */
const viaParts = (text: string) => {
  const m = /^(.*?)\s+via\s+(.+)$/i.exec(text.trim());
  if (!m) return null;
  return {
    rest: m[1]!.trim(),
    stops: m[2]!
      .split(/\s*(?:,|\band\b|\bthen\b)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean),
  };
};

const MAX_STOPS = 3;

/** "book …", "… bulao", "auto chahiye": a ride to book rather than a route to plan. */
const BOOK = /\b(book|bulao|bula do|mangao|chahiye|call (?:an? )?(?:auto|cab|taxi|bike|ride))\b/i;
type RideWord = 'auto' | 'bike' | 'cab' | 'any';
/** First match wins: a named vehicle, else "ride" (no vehicle) compares every class. */
const RIDE_WORDS: [RegExp, RideWord][] = [
  [/\b(rickshaw|riksha|rikshaw|rickshaws|auto)\b/i, 'auto'],
  [/\b(bike taxi|bike|moto|rapido bike|two[- ]?wheeler|2[- ]?wheeler)\b/i, 'bike'],
  [/\b(cab|taxi|car|uber|ola)\b/i, 'cab'],
  [/\b(ride|rides|gaadi|gadi)\b/i, 'any'],
];

/** Booking intent + ride class, or null for an ordinary route request. */
export function rideIntent(text: string): { rideClass: RideWord } | null {
  if (!BOOK.test(text)) return null;
  const rideClass = RIDE_WORDS.find(([re]) => re.test(text))?.[1];
  return rideClass ? { rideClass } : null;
}
const clean = (s: string) => titleCase(s.replace(/[.?!]+$/, '').trim());

/**
 * Keyword parser standing in for the NLU model (and AI Mode's offline fallback). Picks the
 * priority from "quickest/fastest", "cheapest", "least walking", "fewest transfers"; the
 * destination from the text after "to" / "get to" ("Take me home" → "Home"); stops from
 * "via X" ("to Swargate via Deccan") and "X then Y" ("Deccan then Swargate").
 */
export function createMockAiService(): AiService {
  return {
    async parseQuery(text) {
      const priority = priorityPatterns.find(([re]) => re.test(text))?.[1];
      const ride = rideIntent(text);
      if (ride) {
        // "book rickshaw cheapest near me to Talegaon": the destination after "to".
        const dest = /\bto\s+(?:the\s+)?(.+?)[.?!]*$/i.exec(text.trim())?.[1]?.trim();
        if (!dest) return null;
        return {
          to: titleCase(dest),
          priority,
          intent: 'bookRide',
          rideClass: ride.rideClass,
          source: 'keywords',
        };
      }
      let body = text.trim();
      let stops: string[] = [];
      const via = viaParts(body);
      if (via) {
        body = via.rest;
        stops = via.stops;
      }
      const toMatch = /\b(?:get to|to)\s+(?:the\s+)?(.+?)[.?!]*$/i.exec(body);
      const homeMatch = /\b(?:take me|go|head)\s+home\b/i.test(body);
      let to = toMatch?.[1]?.trim() ?? (homeMatch ? 'home' : '');
      // "Hinjewadi via Wakad": no "to", so what's left before "via" is the destination.
      if (!to && via && body) to = body;
      // "Deccan then Swargate", "to FC Road then Deccan then Swargate": all but the last are stops.
      const parts = thenParts(to || body);
      if (parts.length > 1) {
        const last = parts[parts.length - 1]!.replace(/^(?:(?:get\s+)?to\s+)/i, '');
        stops = [
          ...parts.slice(0, -1).map((p) => p.replace(/^(?:(?:get\s+)?to\s+)/i, '')),
          ...stops,
        ];
        to = last;
      }
      if (!to) return null;
      const named = stops.map(clean).filter(Boolean).slice(0, MAX_STOPS);
      return {
        to: titleCase(to.replace(/[.?!]+$/, '')),
        priority,
        stops: named.length ? named : undefined,
        source: 'keywords',
      };
    },
  };
}
