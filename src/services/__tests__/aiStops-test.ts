import { describe, expect, it } from '@jest/globals';

import { createMockAiService } from '../mock/mockAiService';
import { toQuery } from '../supabase/supabaseAiService';

const ctx = { savedPlaces: [], learnFromTrips: true };

describe('AI Mode response stops', () => {
  it('reads stops [{name}] in order', () => {
    expect(
      toQuery({
        to: 'Swargate, Pune',
        priority: 'cheapest',
        stops: [{ name: 'Deccan Gymkhana, Pune' }, { name: 'Shivajinagar, Pune' }],
      }),
    ).toMatchObject({
      to: 'Swargate, Pune',
      priority: 'cheapest',
      stops: ['Deccan Gymkhana, Pune', 'Shivajinagar, Pune'],
    });
  });

  it('works with a response without stops (edge function not redeployed yet)', () => {
    const q = toQuery({ to: 'Swargate, Pune', priority: 'fastest' });
    expect(q).toMatchObject({ to: 'Swargate, Pune', priority: 'fastest', source: 'llm' });
    expect(q?.stops).toBeUndefined();
  });

  it('ignores malformed stops and keeps at most 3', () => {
    expect(toQuery({ to: 'X', stops: 'Deccan' })?.stops).toBeUndefined();
    expect(toQuery({ to: 'X', stops: [{}, { name: ' ' }, 7] })?.stops).toBeUndefined();
    expect(
      toQuery({ to: 'X', stops: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }] })
        ?.stops,
    ).toEqual(['a', 'b', 'c']);
  });
});

describe('keyword fallback parser: via / then', () => {
  const parse = (text: string) => createMockAiService().parseQuery(text, ctx);

  it('"via X"', async () => {
    expect(await parse('to Swargate via Deccan')).toMatchObject({
      to: 'Swargate',
      stops: ['Deccan'],
    });
  });

  it('"via X and Y"', async () => {
    expect(await parse('cheapest to Swargate via Deccan and FC Road')).toMatchObject({
      to: 'Swargate',
      stops: ['Deccan', 'FC Road'],
      priority: 'cheapest',
    });
  });

  it('"X then Y"', async () => {
    expect(await parse('to Deccan then Swargate')).toMatchObject({
      to: 'Swargate',
      stops: ['Deccan'],
    });
  });

  it('"X then Y then Z"', async () => {
    expect(await parse('FC Road then Deccan then Swargate')).toMatchObject({
      to: 'Swargate',
      stops: ['FC Road', 'Deccan'],
    });
  });

  it('"X via Y" without "to"', async () => {
    expect(await parse('Hinjewadi via Wakad')).toMatchObject({ to: 'Hinjewadi', stops: ['Wakad'] });
  });

  it('a bare place name (no via, no to) still returns null', async () => {
    expect(await parse('Swargate')).toBeNull();
  });

  it('no stops stays as before', async () => {
    const q = await parse('quickest way to Pune Station');
    expect(q).toMatchObject({ to: 'Pune Station', priority: 'fastest' });
    expect(q?.stops).toBeUndefined();
  });
});
