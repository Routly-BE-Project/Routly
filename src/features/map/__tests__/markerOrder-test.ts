import { describe, expect, it } from '@jest/globals';

import { appendOnlyOrder } from '../markerOrder';

const it_ = (id: string) => ({ id });
const ids = (r: { ids: string[] }) => r.ids.join('');

describe('appendOnlyOrder (react-native-maps replaces mid-list markers)', () => {
  it('new markers only ever go at the end, whatever order they arrive in', () => {
    const first = appendOnlyOrder([], [it_('m'), it_('c')]);
    expect(ids(first)).toBe('mc');
    // "a" sorts before both: it must still be appended, not inserted.
    expect(ids(appendOnlyOrder(first.ids, [it_('a'), it_('c'), it_('m')]))).toBe('mca');
  });

  it('removed markers drop out; the rest keep their places', () => {
    expect(ids(appendOnlyOrder(['a', 'b', 'c'], [it_('c'), it_('a')]))).toBe('ac');
  });

  it('a marker that comes back after being removed goes to the end', () => {
    const without = appendOnlyOrder(['a', 'b', 'c'], [it_('a'), it_('c')]);
    expect(ids(appendOnlyOrder(without.ids, [it_('b'), it_('a'), it_('c')]))).toBe('acb');
  });

  it('returns the latest item objects', () => {
    const fresh = { id: 'a', v: 2 };
    expect(appendOnlyOrder(['a'], [fresh]).items[0]).toBe(fresh);
  });
});
