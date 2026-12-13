import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  HelpCircle,
  MessageCircle,
  Play,
  RefreshCw,
  Settings,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import { AppShell, type AppRoute } from './components/AppShell.tsx';
import {
  SeasonPassUpgradeCard,
  type UpgradePromptReason,
} from './components/SeasonPassUpgradeCard.tsx';
import { SwUpdateBanner } from './components/SwUpdateBanner.tsx';
import {
  ClientRequestError,
  createApiClient,
  decodeAccessTokenDeviceId,
  getOrCreateDeviceFingerprint,
  loadStoredSession,
  saveStoredSession,
  type AuthSession,
  type DisciplineItem,
  type EntitlementItem,
  type ExamAttemptMode,
  type InstitutionItem,
  type MockExamItem,
  type ReadinessMeResponse,
} from './lib/api-client.ts';
import { formatSittingValidityLabel, saveStoredCheckoutOrder } from './lib/checkout-helpers.ts';
import { isAdminRole } from './lib/admin-helpers.ts';
import {
  buildReadinessViewModel,
  loadStoredReadinessSnapshot,
  saveStoredReadinessSnapshot,
} from './lib/readiness-helpers.ts';
import {
  loadDataSaverOverride,
  resolveEffectiveDataSaver,
  saveDataSaverOverride,
} from './lib/data-saver.ts';
import {
  loadActiveAttemptSession,
  saveActiveAttemptSession,
  type ActiveAttemptSession,
} from './lib/exam-session.ts';
import { createDexieOfflineStorage } from './lib/offline-db.ts';
import {
  createOfflineStudyManager,
  OfflineAccessLockedError,
  type OfflineStudySnapshot,
} from './lib/offline-study.ts';
import { getTelegramHandle, getTelegramSupportUrl } from './lib/support.ts';
import { isExamAttemptActive } from './lib/sw-update.ts';
import { useSwUpdate } from './lib/use-sw-update.ts';
import { AdminPage } from './pages/AdminPage.tsx';
import { CheckoutPage } from './pages/CheckoutPage.tsx';
import { CheckoutStatusPage } from './pages/CheckoutStatusPage.tsx';
import { ExamPlayerPage } from './pages/ExamPlayerPage.tsx';
import { ExamReviewPage } from './pages/ExamReviewPage.tsx';
import { HelpPage } from './pages/HelpPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { OnboardingPage } from './pages/OnboardingPage.tsx';
import { ReadinessPage } from './pages/ReadinessPage.tsx';

function routeFromPathname(pathname: string): AppRoute {
  if (pathname === '/help') return 'help';
  if (pathname === '/readiness') return 'readiness';
  if (pathname === '/onboarding') return 'onboarding';
  if (pathname === '/login') return 'login';
  if (pathname === '/exam') return 'exam';
  if (pathname === '/review') return 'review';
  if (pathname === '/checkout') return 'checkout';
  if (pathname === '/checkout/status') return 'checkout-status';
  if (pathname === '/admin') return 'admin';
  return 'home';
}

function pathnameForRoute(route: AppRoute): string {
  if (route === 'home') return '/';
  if (route === 'checkout-status') return '/checkout/status';
  return `/${route}`;
}

export function App(): React.JSX.Element {
  const apiClient = useMemo(() => createApiClient(), []);
  const offlineStudy = useMemo(
    () => createOfflineStudyManager({ storage: createDexieOfflineStorage() }),
    [],
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [requestedRoute, setRequestedRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? routeFromPathname(window.location.pathname) : 'home',
  );
  const [selectedDiscipline, setSelectedDiscipline] = useState<DisciplineItem | null>(null);
  const [selectedInstitution, setSelectedInstitution] = useState<InstitutionItem | null>(null);

  const [mocks, setMocks] = useState<readonly MockExamItem[]>([]);
  const [freeMocksRemaining, setFreeMocksRemaining] = useState<number>(2);
  const [hasActivePass, setHasActivePass] = useState<boolean>(false);
  const [activeEntitlement, setActiveEntitlement] = useState<EntitlementItem | null>(null);
  const [hasExpiredPass, setHasExpiredPass] = useState<boolean>(false);
  const [checkoutOrderId, setCheckoutOrderId] = useState<string | null>(null);
  const [mocksLoading, setMocksLoading] = useState<boolean>(false);
  const [mocksError, setMocksError] = useState<string | null>(null);
  const [startingAttempt, setStartingAttempt] = useState<boolean>(false);
  const [attemptError, setAttemptError] = useState<string | null>(null);
  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineStudySnapshot | null>(null);
  const [offlineBusy, setOfflineBusy] = useState<boolean>(false);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [selectedOfflineTopicId, setSelectedOfflineTopicId] = useState<string>('');
  const [upgradePrompt, setUpgradePrompt] = useState<{
    readonly reason: UpgradePromptReason;
    readonly message?: string | undefined;
  } | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<ActiveAttemptSession | null>(() =>
    loadActiveAttemptSession(),
  );
  const [reviewAttemptId, setReviewAttemptId] = useState<string | null>(null);
  const [dataSaverOverride, setDataSaverOverride] = useState<boolean | null>(() =>
    session !== null ? loadDataSaverOverride(session.user.id) : null,
  );
  const [savingDataSaver, setSavingDataSaver] = useState<boolean>(false);
  const [readiness, setReadiness] = useState<ReadinessMeResponse | null>(null);
  const [readinessLoading, setReadinessLoading] = useState<boolean>(false);
  const [readinessError, setReadinessError] = useState<string | null>(null);
  const [readinessIsCached, setReadinessIsCached] = useState<boolean>(false);

  const deviceId = useMemo(
    () =>
      session !== null ? (decodeAccessTokenDeviceId(session.accessToken) ?? session.user.id) : '',
    [session],
  );
  const deviceFingerprint = useMemo(() => getOrCreateDeviceFingerprint(), []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleOnline = (): void => setIsOnline(true);
    const handleOffline = (): void => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const navigate = useCallback((nextRoute: AppRoute): void => {
    setRequestedRoute(nextRoute);
    if (typeof window !== 'undefined') {
      const targetPath = pathnameForRoute(nextRoute);
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = (): void => {
      setRequestedRoute(routeFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const needsOnboarding =
    session !== null && (session.user.disciplineId === null || session.user.institutionId === null);

  const activeRoute: AppRoute =
    requestedRoute === 'help'
      ? 'help'
      : session === null
        ? 'login'
        : requestedRoute === 'admin'
          ? 'admin'
          : needsOnboarding || requestedRoute === 'onboarding'
            ? 'onboarding'
            : requestedRoute === 'exam' && activeAttempt !== null
              ? 'exam'
              : requestedRoute === 'review' && reviewAttemptId !== null
                ? 'review'
                : requestedRoute === 'checkout'
                  ? 'checkout'
                  : requestedRoute === 'checkout-status'
                    ? 'checkout-status'
                    : requestedRoute === 'readiness'
                      ? 'readiness'
                      : 'home';

  const withTokenRefresh = useCallback(
    async <T,>(fn: (accessToken: string) => Promise<T>): Promise<T> => {
      if (session === null) {
        navigate('login');
        throw new ClientRequestError('Please sign in again.');
      }

      try {
        return await fn(session.accessToken);
      } catch (err: unknown) {
        if (err instanceof ClientRequestError && err.requiresReauth) {
          try {
            const refreshed = await apiClient.refreshTokens({
              refreshToken: session.refreshToken,
              deviceFingerprint: getOrCreateDeviceFingerprint(),
            });
            const nextSession: AuthSession = {
              accessToken: refreshed.accessToken,
              refreshToken: refreshed.refreshToken,
              user: session.user,
            };
            saveStoredSession(nextSession);
            setSession(nextSession);
            return await fn(refreshed.accessToken);
          } catch {
            saveStoredSession(null);
            setSession(null);
            navigate('login');
            throw new ClientRequestError('Please sign in again.');
          }
        }
        throw err;
      }
    },
    [apiClient, navigate, session],
  );

  const loadMocks = useCallback(async (): Promise<void> => {
    if (session === null || session.user.disciplineId === null) {
      setMocks([]);
      setActiveEntitlement(null);
      setHasExpiredPass(false);
      return;
    }

    setMocksLoading(true);
    setMocksError(null);
    try {
      const [mocksResponse, entitlementsResponse] = await withTokenRefresh((token) =>
        Promise.all([
          apiClient.listMocks(token, session.user.disciplineId ?? undefined),
          apiClient.getMyEntitlements(token),
        ]),
      );
      setMocks(mocksResponse.mocks);
      setFreeMocksRemaining(entitlementsResponse.freeMocksRemaining);
      const currentActive = entitlementsResponse.active[0] ?? null;
      setActiveEntitlement(currentActive);
      setHasActivePass(currentActive !== null || mocksResponse.hasActivePass);
      setHasExpiredPass(currentActive === null && entitlementsResponse.expired.length > 0);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setMocksError(err.userMessage);
      } else {
        setMocksError('Connection is slow. Please try again.');
      }
    } finally {
      setMocksLoading(false);
    }
  }, [apiClient, session, withTokenRefresh]);

  const loadReadiness = useCallback(async (): Promise<void> => {
    if (session === null || session.user.disciplineId === null) {
      setReadiness(null);
      setReadinessError(null);
      setReadinessIsCached(false);
      return;
    }

    const disciplineId = session.user.disciplineId;
    const cached = loadStoredReadinessSnapshot(session.user.id, disciplineId);
    if (!isOnline) {
      if (cached !== null) {
        setReadiness(cached);
        setReadinessError(null);
        setReadinessIsCached(true);
      } else {
        setReadiness(null);
        setReadinessIsCached(false);
        setReadinessError('Connect to the internet to view your pass readiness.');
      }
      return;
    }

    setReadinessLoading(true);
    setReadinessError(null);
    try {
      const result = await withTokenRefresh((token) =>
        apiClient.getMyReadiness(token, disciplineId),
      );
      saveStoredReadinessSnapshot(session.user.id, result);
      setReadiness(result);
      setReadinessIsCached(false);
    } catch (err: unknown) {
      if (cached !== null) {
        setReadiness(cached);
        setReadinessIsCached(true);
        setReadinessError(null);
      } else if (err instanceof ClientRequestError) {
        setReadinessError(err.userMessage);
      } else {
        setReadinessError('Connection is slow. Please try again.');
      }
    } finally {
      setReadinessLoading(false);
    }
  }, [apiClient, isOnline, session, withTokenRefresh]);

  const loadOfflineState = useCallback(async (): Promise<void> => {
    if (session === null || session.user.disciplineId === null) {
      setOfflineSnapshot(null);
      return;
    }
    try {
      const snapshot = await offlineStudy.loadOfflineSnapshot({
        userId: session.user.id,
        deviceId,
        deviceFingerprint,
        disciplineId: session.user.disciplineId,
      });
      setOfflineSnapshot(snapshot);
    } catch {
      // Ignore IndexedDB unavailability in restricted private browsing modes.
    }
  }, [deviceFingerprint, deviceId, offlineStudy, session]);

  const syncPendingOfflineAttempts = useCallback(
    async (options?: { readonly silent?: boolean }): Promise<void> => {
      if (session === null || !isOnline || deviceId.length === 0) {
        return;
      }
      const silent = options?.silent ?? false;
      if (!silent) {
        setOfflineBusy(true);
        setOfflineError(null);
        setOfflineNotice(null);
      }

      try {
        const result = await withTokenRefresh((token) =>
          offlineStudy.flushPendingAttempts({
            apiClient,
            accessToken: token,
            userId: session.user.id,
            deviceId,
          }),
        );

        if (result.ackedCount > 0 || result.syncedAttemptIds.length > 0) {
          await loadOfflineState();
          void loadReadiness();
          if (!silent) {
            setOfflineNotice('Offline results synced to your account.');
          }
        } else if (!silent && result.status === 'idle') {
          setOfflineNotice('All offline results are already synced.');
        }

        if (!silent && result.errorMessage !== null) {
          setOfflineError(result.errorMessage);
        } else if (!silent && result.rejectedCount > 0 && result.ackedCount === 0) {
          setOfflineError(
            'Some offline sessions could not be synced because your Season Pass expired more than 24 hours ago.',
          );
        }
      } catch (err: unknown) {
        if (!silent) {
          if (err instanceof ClientRequestError) {
            setOfflineError(err.userMessage);
          } else {
            setOfflineError(
              'Connection is slow. Your offline results will sync automatically when you are back online.',
            );
          }
        }
      } finally {
        if (!silent) {
          setOfflineBusy(false);
        }
      }
    },
    [
      apiClient,
      deviceId,
      isOnline,
      loadOfflineState,
      loadReadiness,
      offlineStudy,
      session,
      withTokenRefresh,
    ],
  );

  useEffect(() => {
    if (session === null || !isOnline) {
      return;
    }
    void syncPendingOfflineAttempts({ silent: true });
  }, [isOnline, session, syncPendingOfflineAttempts]);

  useEffect(() => {
    if (
      session === null ||
      session.user.disciplineId === null ||
      session.user.institutionId === null
    ) {
      setSelectedDiscipline(null);
      setSelectedInstitution(null);
      setMocks([]);
      setOfflineSnapshot(null);
      setReadiness(null);
      setReadinessError(null);
      setReadinessIsCached(false);
      return;
    }

    let cancelled = false;
    void Promise.all([apiClient.listDisciplines(false), apiClient.listInstitutions()])
      .then(([disciplines, institutions]) => {
        if (cancelled) return;
        setSelectedDiscipline(disciplines.find((d) => d.id === session.user.disciplineId) ?? null);
        setSelectedInstitution(
          institutions.find((i) => i.id === session.user.institutionId) ?? null,
        );
      })
      .catch(() => {
        // Non-blocking summary enrichment; user profile remains usable offline.
      });

    void loadMocks();
    void loadOfflineState();
    void loadReadiness();

    return () => {
      cancelled = true;
    };
  }, [apiClient, loadMocks, loadOfflineState, loadReadiness, session]);

  const handleSignedIn = useCallback(
    (nextSession: AuthSession): void => {
      saveStoredSession(nextSession);
      setSession(nextSession);
      saveActiveAttemptSession(null);
      setActiveAttempt(null);
      setReviewAttemptId(null);
      setUpgradePrompt(null);
      setDataSaverOverride(loadDataSaverOverride(nextSession.user.id));
      if (nextSession.user.disciplineId === null || nextSession.user.institutionId === null) {
        navigate('onboarding');
      } else {
        navigate('home');
      }
    },
    [navigate],
  );

  const handleSignOut = useCallback((): void => {
    const current = session;
    offlineStudy.clearMemoryCache();
    saveStoredSession(null);
    saveStoredCheckoutOrder(null);
    saveActiveAttemptSession(null);
    setSession(null);
    setActiveAttempt(null);
    setReviewAttemptId(null);
    setOfflineSnapshot(null);
    setUpgradePrompt(null);
    setDataSaverOverride(null);
    setActiveEntitlement(null);
    setHasActivePass(false);
    setHasExpiredPass(false);
    setCheckoutOrderId(null);
    setReadiness(null);
    setReadinessError(null);
    setReadinessIsCached(false);
    navigate('login');
    if (current !== null) {
      void apiClient.logout(current.accessToken, current.refreshToken).catch(() => {
        // Local session already cleared.
      });
    }
  }, [apiClient, navigate, offlineStudy, session]);

  const handleSaveProfile = useCallback(
    async (payload: {
      readonly displayName: string | null;
      readonly disciplineId: string;
      readonly institutionId: string;
      readonly dataSaverPref: boolean;
    }): Promise<void> => {
      const updatedUser = await withTokenRefresh((token) =>
        apiClient.updateProfile(token, payload),
      );
      saveDataSaverOverride(updatedUser.id, payload.dataSaverPref);
      setDataSaverOverride(payload.dataSaverPref);
      setSession((prev) => {
        if (prev === null) return null;
        const nextSession: AuthSession = { ...prev, user: updatedUser };
        saveStoredSession(nextSession);
        return nextSession;
      });
      saveActiveAttemptSession(null);
      setActiveAttempt(null);
      setReviewAttemptId(null);
      setUpgradePrompt(null);
      navigate('home');
    },
    [apiClient, navigate, withTokenRefresh],
  );

  const handleStartAttempt = useCallback(
    async (
      mode: ExamAttemptMode,
      mockExamId?: string,
      mockTitle?: string,
      blueprintModuleId?: string,
    ): Promise<void> => {
      setStartingAttempt(true);
      setAttemptError(null);
      setUpgradePrompt(null);

      try {
        const result = await withTokenRefresh((token) =>
          apiClient.startAttempt(token, {
            mode,
            ...(mockExamId !== undefined ? { mockExamId } : {}),
            ...(blueprintModuleId !== undefined ? { blueprintModuleId } : {}),
          }),
        );
        const attemptSession: ActiveAttemptSession = {
          attemptId: result.attemptId,
          mode: result.mode,
          startedAt: result.startedAt,
          expiresAt: result.expiresAt,
          title: mockTitle ?? (mode === 'TIMED' ? 'Timed Mock Exam' : 'Practice Mode'),
        };
        saveActiveAttemptSession(attemptSession);
        setActiveAttempt(attemptSession);
        setReviewAttemptId(null);
        navigate('exam');
        void loadMocks();
      } catch (err: unknown) {
        if (err instanceof ClientRequestError) {
          if (err.code === 'ENTITLEMENT_REQUIRED') {
            setUpgradePrompt({
              reason: mode === 'TUTOR' ? 'practice_mode' : 'free_limit',
              message: err.userMessage,
            });
            return;
          }
          setAttemptError(err.userMessage);
          return;
        }
        setAttemptError('Connection is slow. Please try again.');
      } finally {
        setStartingAttempt(false);
      }
    },
    [apiClient, loadMocks, navigate, withTokenRefresh],
  );

  const handleAttemptCompleted = useCallback(
    (completedAttemptId: string): void => {
      saveActiveAttemptSession(null);
      setActiveAttempt(null);
      setReviewAttemptId(completedAttemptId);
      navigate('review');
      void loadMocks();
      void loadOfflineState();
      void loadReadiness();
      if (isOnline) {
        void syncPendingOfflineAttempts({ silent: true });
      }
    },
    [isOnline, loadMocks, loadOfflineState, loadReadiness, navigate, syncPendingOfflineAttempts],
  );

  const handleDownloadOfflinePack = useCallback(async (): Promise<void> => {
    if (session === null || session.user.disciplineId === null) return;
    setOfflineBusy(true);
    setOfflineError(null);
    setOfflineNotice(null);
    try {
      const result = await withTokenRefresh((token) =>
        offlineStudy.downloadAndStorePack({
          apiClient,
          accessToken: token,
          userId: session.user.id,
          deviceId,
          deviceFingerprint,
          disciplineId: session.user.disciplineId as string,
          passMarkPercent: activeEntitlement?.passMarkPercent ?? 50,
        }),
      );
      setOfflineSnapshot(result.snapshot);
      if (result.status === 'unavailable') {
        setOfflineNotice(
          'Your department offline study pack is not ready yet. Please check back soon.',
        );
      } else {
        setOfflineNotice(
          'Study pack saved on this device. You can now take timed exams and practice offline.',
        );
      }
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        if (err.code === 'ENTITLEMENT_REQUIRED') {
          setUpgradePrompt({ reason: 'practice_mode', message: err.userMessage });
        } else {
          setOfflineError(err.userMessage);
        }
      } else if (err instanceof Error) {
        setOfflineError(err.message);
      } else {
        setOfflineError('Could not download the study pack right now. Please try again.');
      }
    } finally {
      setOfflineBusy(false);
    }
  }, [
    activeEntitlement?.passMarkPercent,
    apiClient,
    deviceFingerprint,
    deviceId,
    offlineStudy,
    session,
    withTokenRefresh,
  ]);

  const handleRefreshOfflineLease = useCallback(async (): Promise<void> => {
    if (
      session === null ||
      session.user.disciplineId === null ||
      offlineSnapshot?.pack === null ||
      offlineSnapshot?.pack === undefined
    ) {
      return;
    }
    const packId = offlineSnapshot.pack.packId;
    const disciplineId = session.user.disciplineId;
    setOfflineBusy(true);
    setOfflineError(null);
    setOfflineNotice(null);
    try {
      const refreshed = await withTokenRefresh((token) =>
        offlineStudy.refreshLeaseOnline({
          apiClient,
          accessToken: token,
          userId: session.user.id,
          deviceId,
          deviceFingerprint,
          packId,
          disciplineId,
          passMarkPercent: activeEntitlement?.passMarkPercent ?? 50,
        }),
      );
      setOfflineSnapshot(refreshed);
      if (refreshed.guard.allowed) {
        setOfflineNotice('Offline study access refreshed.');
      } else {
        setOfflineError(refreshed.guard.userMessage);
      }
      void loadMocks();
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setOfflineError(err.userMessage);
      } else {
        setOfflineError(
          'Connect to the internet to check your pass and continue studying offline.',
        );
      }
    } finally {
      setOfflineBusy(false);
    }
  }, [
    activeEntitlement?.passMarkPercent,
    apiClient,
    deviceFingerprint,
    deviceId,
    loadMocks,
    offlineSnapshot?.pack,
    offlineStudy,
    session,
    withTokenRefresh,
  ]);

  const handleStartOfflineAttempt = useCallback(
    async (
      mode: ExamAttemptMode,
      mockExamId?: string,
      blueprintModuleId?: string,
    ): Promise<void> => {
      if (session === null || session.user.disciplineId === null) return;
      setStartingAttempt(true);
      setOfflineError(null);
      setAttemptError(null);
      try {
        const attemptSession = await offlineStudy.startOfflineAttempt({
          userId: session.user.id,
          deviceId,
          deviceFingerprint,
          disciplineId: session.user.disciplineId,
          mode,
          ...(mockExamId !== undefined ? { mockExamId } : {}),
          ...(blueprintModuleId !== undefined && blueprintModuleId.length > 0
            ? { blueprintModuleId }
            : {}),
        });
        saveActiveAttemptSession(attemptSession);
        setActiveAttempt(attemptSession);
        setReviewAttemptId(null);
        navigate('exam');
      } catch (err: unknown) {
        if (err instanceof OfflineAccessLockedError) {
          setOfflineError(err.userMessage);
          void loadOfflineState();
        } else if (err instanceof Error) {
          setOfflineError(err.message);
        } else {
          setOfflineError('Could not start offline study right now.');
        }
      } finally {
        setStartingAttempt(false);
      }
    },
    [deviceFingerprint, deviceId, loadOfflineState, navigate, offlineStudy, session],
  );

  const handlePracticeTopic = useCallback(
    (blueprintModuleId: string, topicTitle: string): void => {
      if (isOnline) {
        void handleStartAttempt('TUTOR', undefined, `Practice: ${topicTitle}`, blueprintModuleId);
        return;
      }
      if (offlineSnapshot?.unlocked !== null && offlineSnapshot?.unlocked !== undefined) {
        void handleStartOfflineAttempt('TUTOR', undefined, blueprintModuleId);
        return;
      }
      setAttemptError(
        'Connect to the internet or download your offline study pack to practice this topic.',
      );
    },
    [handleStartAttempt, handleStartOfflineAttempt, isOnline, offlineSnapshot?.unlocked],
  );

  const effectiveDataSaver = useMemo(
    () =>
      resolveEffectiveDataSaver({
        profilePref: session?.user.dataSaverPref ?? false,
        localOverride: dataSaverOverride,
      }),
    [dataSaverOverride, session?.user.dataSaverPref],
  );

  const handleToggleDataSaver = useCallback(async (): Promise<void> => {
    if (session === null || savingDataSaver) return;
    const nextValue = !effectiveDataSaver.enabled;
    saveDataSaverOverride(session.user.id, nextValue);
    setDataSaverOverride(nextValue);

    setSession((prev) => {
      if (prev === null) return null;
      const nextSession: AuthSession = {
        ...prev,
        user: { ...prev.user, dataSaverPref: nextValue },
      };
      saveStoredSession(nextSession);
      return nextSession;
    });

    if (!isOnline) {
      return;
    }

    setSavingDataSaver(true);
    try {
      const updatedUser = await withTokenRefresh((token) =>
        apiClient.updateProfile(token, { dataSaverPref: nextValue }),
      );
      setSession((prev) => {
        if (prev === null) return null;
        const nextSession: AuthSession = { ...prev, user: updatedUser };
        saveStoredSession(nextSession);
        return nextSession;
      });
    } catch {
      // Keep the on-device override active if offline or profile sync fails transiently.
    } finally {
      setSavingDataSaver(false);
    }
  }, [apiClient, effectiveDataSaver.enabled, isOnline, savingDataSaver, session, withTokenRefresh]);

  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();
  const isTimedExamActive = activeRoute === 'exam' && activeAttempt?.mode === 'TIMED';
  const isAttemptInProgress = isExamAttemptActive({ activeRoute, activeAttempt });
  const swUpdate = useSwUpdate(isAttemptInProgress);

  const pendingOfflineSyncCount = useMemo(
    () =>
      offlineSnapshot?.recentAttempts.filter(
        (a) => a.status !== 'IN_PROGRESS' && a.syncStatus === 'PENDING',
      ).length ?? 0,
    [offlineSnapshot?.recentAttempts],
  );
  const homeReadinessVm = useMemo(
    () => (readiness !== null ? buildReadinessViewModel(readiness) : null),
    [readiness],
  );

  const offlineAccess =
    session !== null
      ? {
          offlineStudy,
          userId: session.user.id,
          deviceId,
          deviceFingerprint,
        }
      : undefined;

  return (
    <AppShell
      route={activeRoute}
      isAuthenticated={session !== null}
      isAdmin={isAdminRole(session?.user.role)}
      isTimedExamActive={isTimedExamActive}
      isOffline={!isOnline || activeAttempt?.isOffline === true}
      dataSaverActive={effectiveDataSaver.enabled}
      hideChrome={activeRoute === 'exam'}
      onNavigate={navigate}
      onSignOut={session !== null ? handleSignOut : undefined}
    >
      {swUpdate.showPrompt && !isAttemptInProgress && (
        <SwUpdateBanner
          isApplying={swUpdate.isApplying}
          onReload={() => void swUpdate.applyUpdate()}
          onDismiss={swUpdate.dismissUpdate}
        />
      )}
      {activeRoute === 'help' && (
        <HelpPage
          isAuthenticated={session !== null}
          onBack={() => navigate(session !== null ? 'home' : 'login')}
        />
      )}

      {activeRoute === 'login' && (
        <LoginPage
          apiClient={apiClient}
          onSignedIn={handleSignedIn}
          onOpenHelp={() => navigate('help')}
        />
      )}

      {activeRoute === 'onboarding' && session !== null && (
        <OnboardingPage
          apiClient={apiClient}
          user={session.user}
          isFirstSetup={needsOnboarding}
          effectiveDataSaverPref={effectiveDataSaver.enabled}
          onSaveProfile={handleSaveProfile}
          onCancel={!needsOnboarding ? () => navigate('home') : undefined}
        />
      )}

      {activeRoute === 'exam' && session !== null && activeAttempt !== null && (
        <ExamPlayerPage
          apiClient={apiClient}
          attempt={activeAttempt}
          dataSaverPref={effectiveDataSaver.enabled}
          offlineAccess={offlineAccess}
          withTokenRefresh={withTokenRefresh}
          onAttemptCompleted={handleAttemptCompleted}
          onExitToHome={() => {
            saveActiveAttemptSession(null);
            setActiveAttempt(null);
            navigate('home');
          }}
        />
      )}

      {activeRoute === 'review' && session !== null && reviewAttemptId !== null && (
        <ExamReviewPage
          apiClient={apiClient}
          attemptId={reviewAttemptId}
          dataSaverPref={effectiveDataSaver.enabled}
          offlineAccess={offlineAccess}
          withTokenRefresh={withTokenRefresh}
          onBackHome={() => {
            setReviewAttemptId(null);
            navigate('home');
          }}
        />
      )}

      {activeRoute === 'checkout' && session !== null && (
        <CheckoutPage
          apiClient={apiClient}
          disciplineId={session.user.disciplineId}
          hasActivePass={hasActivePass}
          withTokenRefresh={withTokenRefresh}
          onOrderStarted={(orderId) => {
            setCheckoutOrderId(orderId);
            navigate('checkout-status');
          }}
          onBackHome={() => navigate('home')}
        />
      )}

      {activeRoute === 'checkout-status' && session !== null && (
        <CheckoutStatusPage
          apiClient={apiClient}
          initialOrderId={checkoutOrderId}
          withTokenRefresh={withTokenRefresh}
          onPassActivated={() => {
            void loadMocks();
          }}
          onRetryCheckout={() => navigate('checkout')}
          onBackHome={() => {
            setCheckoutOrderId(null);
            navigate('home');
            void loadMocks();
          }}
        />
      )}

      {activeRoute === 'readiness' && session !== null && (
        <ReadinessPage
          readiness={readiness}
          disciplineName={selectedDiscipline?.name ?? null}
          loading={readinessLoading}
          error={readinessError}
          isOnline={isOnline}
          isCachedFallback={readinessIsCached}
          pendingOfflineSyncCount={pendingOfflineSyncCount}
          startingAttempt={startingAttempt}
          attemptError={attemptError}
          upgradePrompt={upgradePrompt}
          onRefresh={() => void loadReadiness()}
          onPracticeTopic={handlePracticeTopic}
          onStartCheckout={() => navigate('checkout')}
          onDismissUpgrade={() => setUpgradePrompt(null)}
          onBackHome={() => navigate('home')}
        />
      )}

      {activeRoute === 'admin' && session !== null && (
        <AdminPage
          apiClient={apiClient}
          userRole={session.user.role}
          withTokenRefresh={withTokenRefresh}
          onCatalogChanged={() => void loadMocks()}
          onBackHome={() => navigate('home')}
        />
      )}

      {activeRoute === 'home' && session !== null && (
        <div className="space-y-6">
          <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">
              {session.user.displayName !== null
                ? `Welcome, ${session.user.displayName}`
                : 'Welcome to Exit_Pass'}
            </h1>
            <p className="mt-1.5 text-[1rem] leading-[1.5] text-muted">
              {hasActivePass ? (
                <span className="font-semibold text-success">
                  {activeEntitlement !== null
                    ? `Pass Active (Valid until ${formatSittingValidityLabel(activeEntitlement.validUntil)})`
                    : 'Pass Active'}{' '}
                  — all exams and Practice Mode are unlocked.
                </span>
              ) : hasExpiredPass ? (
                <>
                  <span className="font-semibold text-warning">Pass Ended</span> —{' '}
                  {freeMocksRemaining > 0 ? (
                    <>
                      you have{' '}
                      <strong className="font-semibold text-text">
                        {freeMocksRemaining} of 2 free timed{' '}
                        {freeMocksRemaining === 1 ? 'exam' : 'exams'}
                      </strong>{' '}
                      left, or renew your Season Pass.
                    </>
                  ) : (
                    'get a Season Pass to unlock all exams and Practice Mode.'
                  )}
                </>
              ) : (
                <>
                  You have{' '}
                  <strong className="font-semibold text-text">
                    {freeMocksRemaining} of 2 free timed{' '}
                    {freeMocksRemaining === 1 ? 'exam' : 'exams'}
                  </strong>{' '}
                  left.
                </>
              )}
            </p>

            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border bg-surface-alt p-3">
                <dt className="text-[0.875rem] font-medium text-muted">Department</dt>
                <dd className="mt-1 text-[1rem] font-semibold text-text">
                  {selectedDiscipline?.name ?? 'Saved on your account'}
                </dd>
              </div>

              <div className="rounded-md border border-border bg-surface-alt p-3">
                <dt className="text-[0.875rem] font-medium text-muted">University / College</dt>
                <dd className="mt-1 text-[1rem] font-semibold text-text">
                  {selectedInstitution?.name ?? 'Saved on your account'}
                </dd>
              </div>
            </dl>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={effectiveDataSaver.enabled}
                disabled={savingDataSaver}
                onClick={() => void handleToggleDataSaver()}
                className={`inline-flex min-h-[48px] items-center gap-2 rounded-md border px-3 text-[0.875rem] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                  effectiveDataSaver.enabled
                    ? 'border-primary bg-[var(--ep-color-info-bg)] text-primary'
                    : 'border-border bg-surface text-text hover:bg-surface-alt'
                }`}
              >
                <WifiOff
                  className="h-5 w-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  Data-Saver: {effectiveDataSaver.enabled ? 'On' : 'Off'}
                  {effectiveDataSaver.source === 'browser-save-data' ? ' (Auto)' : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate('onboarding')}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Settings className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Edit Profile</span>
              </button>

              {!hasActivePass && (
                <button
                  type="button"
                  onClick={() => navigate('checkout')}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <CreditCard className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Get Season Pass</span>
                </button>
              )}
            </div>
          </section>

          {upgradePrompt !== null && (
            <SeasonPassUpgradeCard
              reason={upgradePrompt.reason}
              customMessage={upgradePrompt.message}
              onStartCheckout={() => navigate('checkout')}
              onDismiss={() => setUpgradePrompt(null)}
            />
          )}

          {upgradePrompt === null &&
            !hasActivePass &&
            (freeMocksRemaining === 0 || hasExpiredPass) && (
              <SeasonPassUpgradeCard
                reason={hasExpiredPass ? 'pass_ended' : 'free_limit'}
                onStartCheckout={() => navigate('checkout')}
              />
            )}

          {activeAttempt !== null && (
            <section
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-4"
            >
              <div>
                <h2 className="text-[1rem] font-semibold text-text">
                  You have an exam in progress
                </h2>
                <p className="text-[0.875rem] text-muted">{activeAttempt.title}</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('exam')}
                className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                Resume
              </button>
            </section>
          )}

          {attemptError !== null && (
            <div
              role="alert"
              className="rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.875rem] text-danger"
            >
              {attemptError}
            </div>
          )}

          <section
            aria-labelledby="home-readiness-heading"
            className="rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="home-readiness-heading"
                    className="text-[1.25rem] font-semibold text-text"
                  >
                    Pass Readiness
                  </h2>
                  {homeReadinessVm !== null && (
                    <span className="rounded-sm border border-border bg-surface-alt px-2.5 py-0.5 text-[0.875rem] font-semibold text-text">
                      {homeReadinessVm.bandDisplay.label}
                    </span>
                  )}
                  {homeReadinessVm !== null && homeReadinessVm.offlineNote !== null && (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-[var(--ep-color-info-bg)] px-2 py-0.5 text-[0.75rem] font-semibold text-primary">
                      <WifiOff
                        className="h-3.5 w-3.5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{homeReadinessVm.offlineNote}</span>
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[0.875rem] text-muted">
                  {homeReadinessVm !== null
                    ? homeReadinessVm.sampleSummary
                    : readinessLoading
                      ? 'Checking your topic progress...'
                      : 'See your progress across exam topics and practice your weakest areas.'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate('readiness')}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <TrendingUp
                  className="h-5 w-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>View Readiness &amp; Topics</span>
              </button>
            </div>
          </section>

          <section
            aria-labelledby="offline-study-heading"
            className="rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="offline-study-heading" className="text-[1.25rem] font-semibold text-text">
                    Study Offline
                  </h2>
                  {!isOnline && (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-[var(--ep-color-info-bg)] px-2 py-0.5 text-[0.75rem] font-semibold text-text">
                      <WifiOff
                        className="h-3.5 w-3.5 text-primary"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Studying Offline</span>
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[0.875rem] text-muted">
                  Download your study pack on Wi-Fi to take timed exams and topic practice without
                  internet.
                </p>
              </div>

              {(hasActivePass || offlineSnapshot?.hasPack === true) && isOnline && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={offlineBusy}
                    onClick={() => void handleDownloadOfflinePack()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-surface disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <Download
                      className="h-5 w-5 shrink-0 text-primary"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>
                      {offlineBusy
                        ? 'Downloading...'
                        : offlineSnapshot?.hasPack === true
                          ? 'Update Offline Pack'
                          : 'Download for Offline Use'}
                    </span>
                  </button>

                  {offlineSnapshot?.hasPack === true && (
                    <button
                      type="button"
                      disabled={offlineBusy}
                      onClick={() => void handleRefreshOfflineLease()}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <RefreshCw
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Refresh Access</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {offlineNotice !== null && (
              <div
                role="status"
                className="mt-4 flex items-center gap-2 rounded-md border border-success bg-[var(--ep-color-success-bg)] p-3 text-[0.875rem] text-success"
              >
                <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{offlineNotice}</span>
              </div>
            )}

            {offlineError !== null && (
              <div
                role="alert"
                className="mt-4 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] text-danger"
              >
                {offlineError}
              </div>
            )}

            {!hasActivePass && offlineSnapshot?.hasPack !== true && (
              <p className="mt-4 rounded-md border border-border bg-surface-alt p-4 text-[0.875rem] text-muted">
                Offline study packs are unlocked with a Season Pass.
              </p>
            )}

            {offlineSnapshot?.hasPack === true && !offlineSnapshot.guard.allowed && (
              <div
                role="alert"
                className="mt-4 space-y-3 rounded-md border border-warning bg-[var(--ep-color-warning-bg)] p-4 text-[0.875rem] text-text"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-warning"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <p>{offlineSnapshot.guard.userMessage}</p>
                </div>
                {isOnline && (
                  <button
                    type="button"
                    disabled={offlineBusy}
                    onClick={() => void handleRefreshOfflineLease()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <RefreshCw className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{offlineBusy ? 'Checking...' : 'Check Connection & Re-sync'}</span>
                  </button>
                )}
              </div>
            )}

            {offlineSnapshot?.unlocked !== null && offlineSnapshot?.unlocked !== undefined && (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem]">
                  <span className="font-semibold text-success">
                    Ready offline ({offlineSnapshot.unlocked.questionCount} questions,{' '}
                    {Math.max(1, Math.round(offlineSnapshot.unlocked.sizeBytes / 1024))} KB)
                  </span>
                  {offlineSnapshot.unlocked.leaseExpiresAt !== null && (
                    <span className="text-muted">
                      Offline access valid until{' '}
                      {formatSittingValidityLabel(offlineSnapshot.unlocked.leaseExpiresAt)}
                    </span>
                  )}
                </div>

                {offlineSnapshot.unlocked.topics.length > 0 && (
                  <div className="rounded-md border border-border bg-surface-alt p-4">
                    <label
                      htmlFor="offline-topic-select"
                      className="block text-[0.875rem] font-semibold text-text"
                    >
                      Practice by Topic (Offline)
                    </label>
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                      <select
                        id="offline-topic-select"
                        value={selectedOfflineTopicId}
                        onChange={(e) => setSelectedOfflineTopicId(e.target.value)}
                        className="min-h-[48px] flex-1 rounded-md border border-border bg-surface px-3 text-[0.875rem] text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <option value="">
                          All Topics ({offlineSnapshot.unlocked.questionCount} questions)
                        </option>
                        {offlineSnapshot.unlocked.topics.map((topic) => (
                          <option key={topic.id} value={topic.id}>
                            {topic.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={startingAttempt}
                        onClick={() =>
                          void handleStartOfflineAttempt(
                            'TUTOR',
                            undefined,
                            selectedOfflineTopicId || undefined,
                          )
                        }
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <BookCheck
                          className="h-5 w-5 shrink-0 text-primary"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Start Offline Practice</span>
                      </button>
                    </div>
                  </div>
                )}

                {offlineSnapshot.unlocked.mockExams.length > 0 && (
                  <ul className="space-y-2.5">
                    {offlineSnapshot.unlocked.mockExams.map((mock) => (
                      <li
                        key={mock.id}
                        className="flex flex-col gap-3 rounded-md border border-border bg-surface-alt p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <h3 className="text-[1rem] font-semibold text-text">{mock.title}</h3>
                          <p className="mt-0.5 text-[0.875rem] text-muted">
                            {mock.durationMinutes} min · {mock.questionCount} questions · Offline
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={startingAttempt}
                            onClick={() => void handleStartOfflineAttempt('TIMED', mock.id)}
                            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            <Play
                              className="h-4 w-4 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>Start Offline Exam</span>
                          </button>
                          <button
                            type="button"
                            disabled={startingAttempt}
                            onClick={() => void handleStartOfflineAttempt('TUTOR', mock.id)}
                            className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            Practice Offline
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {offlineSnapshot !== null &&
              offlineSnapshot.recentAttempts.filter((a) => a.status !== 'IN_PROGRESS').length >
                0 && (
                <div className="mt-4 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[0.875rem] font-semibold text-text">
                      Recent Offline Results
                    </h3>
                    {isOnline &&
                      offlineSnapshot.recentAttempts.some(
                        (a) => a.status !== 'IN_PROGRESS' && a.syncStatus === 'PENDING',
                      ) && (
                        <button
                          type="button"
                          disabled={offlineBusy}
                          onClick={() => void syncPendingOfflineAttempts({ silent: false })}
                          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 text-[0.875rem] font-semibold text-primary hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <RefreshCw
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>{offlineBusy ? 'Syncing...' : 'Sync Offline Results'}</span>
                        </button>
                      )}
                  </div>
                  <ul className="mt-2 space-y-2">
                    {offlineSnapshot.recentAttempts
                      .filter((a) => a.status !== 'IN_PROGRESS')
                      .slice(0, 5)
                      .map((att) => (
                        <li
                          key={att.attemptId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-alt px-3 py-2.5 text-[0.875rem]"
                        >
                          <div>
                            <p className="font-semibold text-text">{att.title}</p>
                            <p className="text-muted">
                              {att.scoreCorrect ?? 0} / {att.scoreTotal ?? 0} (
                              {att.scorePercent ?? 0}%) · {att.passed ? 'Passed' : 'Failed'} · Taken
                              offline · {att.syncStatus === 'SYNCED' ? 'Synced' : 'Waiting to sync'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setReviewAttemptId(att.attemptId);
                              navigate('review');
                            }}
                            className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-3 font-semibold text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            Review Answers
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
          </section>

          <section
            aria-labelledby="mock-exams-heading"
            className="rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="mock-exams-heading" className="text-[1.25rem] font-semibold text-text">
                  Mock Exams &amp; Practice Mode
                </h2>
                <p className="mt-1 text-[0.875rem] text-muted">
                  Exam Mode is timed (50% pass mark). Practice Mode unlocks with a Season Pass.
                </p>
              </div>

              <button
                type="button"
                disabled={startingAttempt}
                onClick={() => void handleStartAttempt('TUTOR')}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-surface disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <BookCheck
                  className="h-5 w-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Start Practice Mode</span>
              </button>
            </div>

            {mocksLoading && (
              <div className="mt-4 space-y-3" aria-label="Loading mock exams">
                <div className="h-24 rounded-md bg-surface-alt" />
                <div className="h-24 rounded-md bg-surface-alt" />
              </div>
            )}

            {!mocksLoading && mocksError !== null && (
              <div
                role="alert"
                className="mt-4 space-y-3 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.875rem] text-danger"
              >
                <p>{mocksError}</p>
                <button
                  type="button"
                  onClick={() => void loadMocks()}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-danger bg-surface px-4 font-semibold text-danger hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {!mocksLoading && mocksError === null && mocks.length === 0 && (
              <p className="mt-4 rounded-md border border-border bg-surface-alt p-4 text-[0.875rem] text-muted">
                No published mock exams are available for this department yet. Please check back
                soon.
              </p>
            )}

            {!mocksLoading && mocksError === null && mocks.length > 0 && (
              <ul className="mt-4 space-y-3">
                {mocks.map((mock) => (
                  <li key={mock.id} className="rounded-md border border-border bg-surface-alt p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3 className="text-[1.125rem] font-semibold text-text">{mock.title}</h3>
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.875rem] text-muted">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                            <span>{mock.durationMinutes} min</span>
                          </span>
                          <span>{mock.questionCount} questions</span>
                          <span>
                            {mock.isFreeEligible ? 'Free exam eligible' : 'Season Pass exam'}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          disabled={startingAttempt}
                          onClick={() => void handleStartAttempt('TIMED', mock.id, mock.title)}
                          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Play
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Start Exam Mode</span>
                        </button>

                        <button
                          type="button"
                          disabled={startingAttempt}
                          onClick={() => void handleStartAttempt('TUTOR', mock.id, mock.title)}
                          className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          Practice Mode
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row">
              <button
                type="button"
                onClick={() => navigate('help')}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <HelpCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Read How to Use &amp; FAQ</span>
              </button>

              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Message @{telegramHandle} on Telegram</span>
              </a>
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}
