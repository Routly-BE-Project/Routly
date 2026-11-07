/**
 * Close mode's "About" never renders the place sheet over the lock screen: it unlocks,
 * leaves the overlay, opens the app, and only then opens the sheet.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../../../../modules/routly-assist', () => ({
  isLocked: jest.fn(() => true),
  dismissKeyguard: jest.fn(),
  leaveAssist: jest.fn(),
  dismissAssist: jest.fn(),
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('../../trip/tripStore', () => ({
  useTripStore: { getState: () => ({ retry: jest.fn() }) },
}));

/* eslint-disable import/first -- after the mocks above */
import { router } from 'expo-router';

import * as assist from '../../../../modules/routly-assist';
import { usePlaceInfoStore } from '../../placeInfo/placeInfoStore';
import { openApp } from '../assistActions';
/* eslint-enable import/first */

const native = assist as unknown as {
  isLocked: jest.Mock<() => boolean>;
  dismissKeyguard: jest.Mock<() => Promise<boolean>>;
  leaveAssist: jest.Mock;
};
const replace = router.replace as unknown as jest.Mock;
const swargate = { placeId: 'ChIJ_swargate_000000000', name: 'Swargate' };

describe('close mode "About this place"', () => {
  let openSpy: jest.SpiedFunction<(t: typeof swargate) => void>;

  beforeEach(() => {
    jest.clearAllMocks();
    usePlaceInfoStore.setState({ target: null });
    openSpy = jest.spyOn(usePlaceInfoStore.getState(), 'open');
    native.isLocked.mockReturnValue(true);
  });

  it('waits for the unlock before opening anything', async () => {
    let unlock: (ok: boolean) => void = () => {};
    native.dismissKeyguard.mockImplementation(() => new Promise((r) => (unlock = r)));
    const done = openApp({ kind: 'placeInfo', place: swargate });
    await Promise.resolve();

    expect(native.dismissKeyguard).toHaveBeenCalledTimes(1);
    expect(usePlaceInfoStore.getState().target).toBeNull();
    expect(native.leaveAssist).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    unlock(true);
    await done;
    expect(usePlaceInfoStore.getState().target).toEqual(swargate);
  });

  it('leaves the lock-screen overlay, then opens the app, then the sheet', async () => {
    native.dismissKeyguard.mockResolvedValue(true);
    await openApp({ kind: 'placeInfo', place: swargate });
    const unlocked = native.dismissKeyguard.mock.invocationCallOrder[0]!;
    const left = native.leaveAssist.mock.invocationCallOrder[0]!;
    const navigated = replace.mock.invocationCallOrder[0]!;
    const opened = openSpy.mock.invocationCallOrder[0]!;
    expect(unlocked).toBeLessThan(left);
    expect(left).toBeLessThan(navigated);
    expect(navigated).toBeLessThan(opened);
    expect(replace).toHaveBeenCalledWith('/routes');
  });

  it('a cancelled unlock opens nothing and stays on the overlay', async () => {
    native.dismissKeyguard.mockResolvedValue(false);
    await openApp({ kind: 'placeInfo', place: swargate });
    expect(usePlaceInfoStore.getState().target).toBeNull();
    expect(native.leaveAssist).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('when not locked: no unlock prompt, still leaves the overlay first', async () => {
    native.isLocked.mockReturnValue(false);
    await openApp({ kind: 'placeInfo', place: swargate });
    expect(native.dismissKeyguard).not.toHaveBeenCalled();
    expect(native.leaveAssist.mock.invocationCallOrder[0]!).toBeLessThan(
      openSpy.mock.invocationCallOrder[0]!,
    );
  });

  it('the close-mode screens never render the place sheet themselves', () => {
    const dir = join(__dirname, '..');
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n))) {
      expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/PlaceInfoSheet/);
    }
  });
});
