import type { Place, Priority } from '@/services';
import {
  rideClassLabel,
  type RideChoice,
  type RideEstimate,
  type RidePriority,
} from '@/services/rideCompare';

/** Close mode's wording (CLOSE_MODE_SPEC.md §3), kept apart from the views for tests. */

/** Saying one of these closes the overlay. */
const CANCEL_WORDS =
  /^(cancel|close|stop|never ?mind|cancel karo|band karo|rehne do|rahne do|kuch nahi)[.!]?$/i;
export const isCancel = (text: string) => CANCEL_WORDS.test(text.trim());

/** "Talegaon Dabhade" (area repeating the name is dropped), else "Baner, Pune". */
export const placeLabel = (p: Pick<Place, 'name' | 'area'>) =>
  p.area && !p.name.includes(p.area) && !p.area.includes(p.name) ? `${p.name}, ${p.area}` : p.name;

export const fareText = (e: Pick<RideEstimate, 'min' | 'max'>) =>
  e.min === e.max ? `₹${e.min}` : `₹${e.min}–${e.max}`;

const ridePriorityWord: Record<RidePriority, string> = {
  cheapest: 'cheapest',
  fastest: 'fastest-pickup',
};

export const rideTitle = (priority: RidePriority, choice: RideChoice, to: string) =>
  `Here’s your ${ridePriorityWord[priority]} ${choice === 'any' ? 'ride' : rideClassLabel[choice].toLowerCase()} to ${to}`;

/** Why this provider, one line; the final price is always the provider's. */
export function rideReason(e: RideEstimate, isTop: boolean, priority: RidePriority): string {
  const final = `Final price shown in ${e.name}.`;
  if (isTop && priority === 'cheapest') return `Lowest estimated fare for this trip. ${final}`;
  if (isTop) return `Shortest typical pickup (~${e.pickupMin} min, not live). ${final}`;
  return `Typical pickup ~${e.pickupMin} min. ${final}`;
}

export const routePriority: Record<Priority, { word: string; label: string }> = {
  fastest: { word: 'fastest way', label: 'Fastest' },
  cheapest: { word: 'cheapest way', label: 'Cheapest' },
  walking: { word: 'least-walking way', label: 'Least walking' },
  transfers: { word: 'fewest-transfers way', label: 'Fewest transfers' },
};

export const routeTitle = (priority: Priority, to: string) =>
  `Here’s your ${routePriority[priority].word} to ${to}`;

export const handoffNote = (name: string) =>
  `You confirm the ride and pay inside ${name}. Routly opens the app and fills what it can.`;
