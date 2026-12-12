import { useCallback, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import {
  applySwUpdateSafely,
  canApplySwUpdate,
  checkForSwUpdateSafely,
  shouldReloadOnControlling,
  shouldShowSwUpdatePrompt,
} from './sw-update.ts';

export interface SwUpdateControls {
  readonly showPrompt: boolean;
  readonly offlineReady: boolean;
  readonly isApplying: boolean;
  readonly applyUpdate: () => Promise<void>;
  readonly dismissUpdate: () => void;
}

/**
 * Registers the Workbox service worker in `prompt` mode and ensures waiting
 * updates never prompt or reload while an exam attempt is in progress (`FR-026`).
 */
export function useSwUpdate(isAttemptInProgress: boolean): SwUpdateControls {
  const isAttemptInProgressRef = useRef<boolean>(isAttemptInProgress);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const [isDismissed, setIsDismissed] = useState<boolean>(false);
  const [isApplying, setIsApplying] = useState<boolean>(false);

  useEffect(() => {
    isAttemptInProgressRef.current = isAttemptInProgress;
  }, [isAttemptInProgress]);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedRefresh() {
      setIsDismissed(false);
    },
    onNeedReload() {
      if (shouldReloadOnControlling(isAttemptInProgressRef.current)) {
        window.location.reload();
        return;
      }
      // Another tab activated a waiting SW while this tab is mid-exam; defer reload
      // and surface the prompt only after the attempt finishes.
      setNeedRefresh(true);
      setIsDismissed(false);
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

  const applyUpdate = useCallback(async (): Promise<void> => {
    if (
      !canApplySwUpdate({
        needRefresh,
        isAttemptInProgress: isAttemptInProgressRef.current,
        isApplying,
      })
    ) {
      return;
    }

    setIsApplying(true);
    try {
      const triggered = await applySwUpdateSafely({
        needRefresh,
        isAttemptInProgress: isAttemptInProgressRef.current,
        isApplying,
        updateServiceWorker,
      });
      if (!triggered) {
        setIsApplying(false);
      }
    } catch {
      setIsApplying(false);
    }
  }, [isApplying, needRefresh, updateServiceWorker]);

  const dismissUpdate = useCallback((): void => {
    setIsDismissed(true);
  }, []);

  const showPrompt = shouldShowSwUpdatePrompt({
    needRefresh,
    isAttemptInProgress,
    isDismissed,
  });

  return {
    showPrompt,
    offlineReady,
    isApplying,
    applyUpdate,
    dismissUpdate,
  };
}
