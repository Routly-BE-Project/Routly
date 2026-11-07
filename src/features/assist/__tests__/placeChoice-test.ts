import { describe, expect, it } from '@jest/globals';

import { choosePlace } from '../placeChoice';

const s = (primary: string, secondary = 'Pune, Maharashtra') => ({
  placeId: primary.toLowerCase().replace(/\s+/g, '-'),
  primary,
  secondary,
});

describe('choosePlace', () => {
  it('returns none without suggestions', () => {
    expect(choosePlace('Swargate, Pune', [])).toEqual({ kind: 'none' });
  });

  it('picks the only suggestion', () => {
    const only = s('Pimpri Colony');
    expect(choosePlace('Pimpri Colony, Pune', [only])).toEqual({ kind: 'pick', place: only });
  });

  it('picks the top suggestion when it is named exactly as asked', () => {
    const list = [s('Hinjewadi'), s('Hinjewadi Phase 1'), s('Hinjewadi Phase 2')];
    expect(choosePlace('Hinjewadi, Pune', list)).toEqual({ kind: 'pick', place: list[0] });
  });

  it('ignores case, spaces and punctuation', () => {
    const list = [s('Shivajinagar Metro Station'), s('Shivajinagar Bus Stand')];
    expect(choosePlace('shivaji-nagar metro station, Pune', list)).toEqual({
      kind: 'pick',
      place: list[0],
    });
  });

  it('picks the one match named like the request even when not first', () => {
    const list = [s('Pune Junction Mall'), s('Pune Railway Station'), s('Swargate')];
    expect(choosePlace('Pune Railway Station', list)).toEqual({ kind: 'pick', place: list[1] });
  });

  it('offers the top 3 for a misspelt name instead of guessing', () => {
    const list = [s('Hinjewadi'), s('Hinjewadi Phase 1'), s('Hinjewadi Phase 2'), s('Wakad')];
    expect(choosePlace('hinjawadi', list)).toEqual({ kind: 'choose', options: list.slice(0, 3) });
  });

  it('offers choices when several matches start with the name', () => {
    const list = [s('Phoenix Marketcity Viman Nagar'), s('Phoenix Mall Wakad')];
    expect(choosePlace('Phoenix', list)).toEqual({ kind: 'choose', options: list });
  });
});
