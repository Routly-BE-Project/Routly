import { useEffect } from 'react';
import { BackHandler } from 'react-native';

import { useAuthStore } from '@/store/authStore';

import { leaveAssist, revealAssist } from '../../../modules/routly-assist';

import { AssistPanel, OpenRoutlyNotice } from './AssistPanel';
import { closeOverlay, openApp } from './assistActions';
import { CloseModeSearch } from './CloseModeSearch';

export const SIGNED_OUT_TEXT = 'Sign in to Routly to ask for routes.';

/**
 * Close mode overlay (power-button long-press, also over the lock screen). This route is
 * outside the signed-in guard, so it gates itself: signed out, only a sign-in message and
 * Open Routly; the search (CloseModeSearch, which reads the trip, map and prefs stores and
 * calls AI Mode) isn't mounted at all.
 */
export function AssistScreen() {
  const signedIn = useAuthStore((s) => s.status === 'signedIn');

  // On screen: drop the launch cover; leaving: never over the lock screen again.
  useEffect(() => {
    revealAssist();
    return () => leaveAssist();
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeOverlay();
      return true;
    });
    return () => sub.remove();
  }, []);

  if (signedIn) return <CloseModeSearch />;
  return (
    <AssistPanel>
      <OpenRoutlyNotice text={SIGNED_OUT_TEXT} onOpen={() => void openApp()} />
    </AssistPanel>
  );
}
