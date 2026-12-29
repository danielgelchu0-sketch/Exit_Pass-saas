import { useEffect, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { checkForSwUpdateSafely } from './sw-update.ts';

/**
 * Registers the Workbox service worker in silent `autoUpdate` mode so updated
 * workers activate in the background and take effect on refresh without interrupting students.
 */
export function useSwUpdate(isAttemptInProgress: boolean): void {
  const isAttemptInProgressRef = useRef<boolean>(isAttemptInProgress);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);

  useEffect(() => {
    isAttemptInProgressRef.current = isAttemptInProgress;
  }, [isAttemptInProgress]);

  useRegisterSW({
    onNeedReload() {
      // Silent background activation: avoid force-reloading active sessions;
      // the newly activated service worker serves the updated app on next refresh.
    },
    onRegisteredSW(_swUrl, registration) {
      registrationRef.current = registration;
    },
    onRegisterError() {
      // Ignore SW registration failures on unsupported browsers or restricted contexts.
    },
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    const triggerUpdateCheck = (): void => {
      if (document.visibilityState === 'hidden') return;
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      void checkForSwUpdateSafely({
        registration: registrationRef.current,
        isAttemptInProgress: isAttemptInProgressRef.current,
        isOnline,
      }).catch(() => {
        // Non-blocking background update check.
      });
    };

    document.addEventListener('visibilitychange', triggerUpdateCheck);
    window.addEventListener('online', triggerUpdateCheck);

    return () => {
      document.removeEventListener('visibilitychange', triggerUpdateCheck);
      window.removeEventListener('online', triggerUpdateCheck);
    };
  }, []);
}
