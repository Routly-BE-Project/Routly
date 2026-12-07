/**
 * Marker order that only ever appends.
 *
 * react-native-maps 1.27 on Android (new architecture) keeps the map's markers in a list
 * and, when a marker is added anywhere but at the end, *replaces* the one at that position
 * (`features.set(index, …)` in MapView.safeAddFeature). The replaced marker stays on the
 * map untracked: it is never removed, and once its React view is gone it is drawn as
 * Google's default red pin. So a marker list that changes must keep the order its markers
 * were first shown in and only add new ones at the end (and be the map's last children).
 *
 * Returns the items in that order: previously shown ids first (minus removed ones), then
 * new ones in the order given.
 */
export function appendOnlyOrder<T extends { id: string }>(
  prevIds: readonly string[],
  items: readonly T[],
) {
  const byId = new Map(items.map((it) => [it.id, it]));
  const kept = prevIds.filter((id) => byId.has(id));
  const keptSet = new Set(kept);
  const order = [...kept, ...items.filter((it) => !keptSet.has(it.id)).map((it) => it.id)];
  return { ids: order, items: order.map((id) => byId.get(id)!) };
}
