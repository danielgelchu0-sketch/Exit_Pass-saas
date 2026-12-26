import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookCheck,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Download,
  Play,
  RefreshCw,
  Sparkles,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import { AppShell, type AppRoute } from './components/AppShell.tsx';
import { SeasonPassShowcaseModal } from './components/SeasonPassShowcaseModal.tsx';
import {
  SeasonPassUpgradeCard,
  type UpgradePromptReason,
} from './components/SeasonPassUpgradeCard.tsx';
import { SwUpdateBanner } from './components/SwUpdateBanner.tsx';
import { ExamCatalogCard } from './components/ExamCatalogCard.tsx';
import { PracticeSetCard } from './components/PracticeSetCard.tsx';
import {
  ClientRequestError,
  createApiClient,
  decodeAccessTokenDeviceId,
  getOrCreateDeviceFingerprint,
  loadStoredSession,
  saveStoredSession,
  syncDeviceFingerprintBackup,
  type AuthSession,
  type DisciplineItem,
  type EntitlementItem,
  type ExamAttemptMode,
  type BlueprintModuleItem,
  type MockExamItem,
  type ReadinessMeResponse,
} from './lib/api-client.ts';
import {
  loadTransientCheckoutToken,
  saveStoredCheckoutOrder,
  saveTransientCheckoutToken,
} from './lib/checkout-helpers.ts';
import { isAdminRole } from './lib/admin-helpers.ts';
import { resolvePostAuthRoute } from './lib/auth-navigation.ts';
import {
  countExitExams,
  countFreeEligibleExams,
  countModelExams,
  countPaidExams,
  groupDepartmentExams,
  isFreeExitMock,
  selectFreePreviewMock,
  totalQuestionCount,
} from './lib/exam-catalog.ts';
import {
  buildReadinessViewModel,
  loadStoredReadinessSnapshot,
  saveStoredReadinessSnapshot,
} from './lib/readiness-helpers.ts';
import { resolveEffectiveDataSaver } from './lib/data-saver.ts';
import {
  loadActiveAttemptSession,
  saveActiveAttemptSession,
  type ActiveAttemptSession,
} from './lib/exam-session.ts';
import { decideAttemptLaunchRoute } from './lib/offline-attempt-routing.ts';
import { createSessionRefreshCoordinator } from './lib/session-refresh.ts';
import { createDexieOfflineStorage } from './lib/offline-db.ts';
import {
  createOfflineStudyManager,
  OfflineAccessLockedError,
  type OfflineStudySnapshot,
} from './lib/offline-study.ts';
import { isExamAttemptActive } from './lib/sw-update.ts';
import {
  applyThemeToDocument,
  resolveInitialTheme,
  saveStoredTheme,
  type ThemeMode,
} from './lib/theme.ts';
import { resolvePlayTwaMode } from './lib/twa.ts';
import { useSwUpdate } from './lib/use-sw-update.ts';
import { useIsDesktopLayout } from './lib/viewport.ts';
import { LoginPage } from './pages/LoginPage.tsx';

const AboutPage = lazy(() =>
  import('./pages/AboutPage.tsx').then((module) => ({ default: module.AboutPage })),
);
const ExamPlayerPage = lazy(() =>
  import('./pages/ExamPlayerPage.tsx').then((module) => ({ default: module.ExamPlayerPage })),
);
const ExamReviewPage = lazy(() =>
  import('./pages/ExamReviewPage.tsx').then((module) => ({ default: module.ExamReviewPage })),
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage.tsx').then((module) => ({ default: module.AdminPage })),
);
const CheckoutPage = lazy(() =>
  import('./pages/CheckoutPage.tsx').then((module) => ({ default: module.CheckoutPage })),
);
const AdminPaymentsPage = lazy(() =>
  import('./pages/AdminPaymentsPage.tsx').then((module) => ({ default: module.AdminPaymentsPage })),
);
const CheckoutStatusPage = lazy(() =>
  import('./pages/CheckoutStatusPage.tsx').then((module) => ({
    default: module.CheckoutStatusPage,
  })),
);
const DeleteAccountPage = lazy(() =>
  import('./pages/DeleteAccountPage.tsx').then((module) => ({ default: module.DeleteAccountPage })),
);
const HelpPage = lazy(() =>
  import('./pages/HelpPage.tsx').then((module) => ({ default: module.HelpPage })),
);
const LegalPage = lazy(() =>
  import('./pages/LegalPage.tsx').then((module) => ({ default: module.LegalPage })),
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage.tsx').then((module) => ({ default: module.OnboardingPage })),
);
const ReadinessPage = lazy(() =>
  import('./pages/ReadinessPage.tsx').then((module) => ({ default: module.ReadinessPage })),
);

function LazyPage(props: { readonly children: React.ReactNode }): React.JSX.Element {
  return (
    <Suspense
      fallback={
        <div role="status" className="ep-card text-[0.9375rem] text-muted">
          Loading page...
        </div>
      }
    >
      {props.children}
    </Suspense>
  );
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: 'accepted' | 'dismissed' }>;
}

function routeFromPathname(pathname: string): AppRoute {
  if (pathname === '/about') return 'about';
  if (pathname === '/help') return 'help';
  if (pathname === '/terms') return 'terms';
  if (pathname === '/privacy') return 'privacy';
  if (pathname === '/delete-account') return 'delete-account';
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
  const sessionRef = useRef<AuthSession | null>(session);
  const refreshCoordinator = useMemo(() => createSessionRefreshCoordinator(), []);
  const [requestedRoute, setRequestedRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? routeFromPathname(window.location.pathname) : 'home',
  );
  const currentRouteRef = useRef<AppRoute>(requestedRoute);
  const routeHistoryRef = useRef<AppRoute[]>([]);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [loginPreferredMode, setLoginPreferredMode] = useState<'signin' | 'signup'>('signin');
  const isPlayTwa = useMemo(() => resolvePlayTwaMode(), []);
  const isDesktop = useIsDesktopLayout();
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(
    null,
  );
  const [showcaseOpen, setShowcaseOpen] = useState<boolean>(false);
  const [theme, setTheme] = useState<ThemeMode>(() => resolveInitialTheme());
  const [selectedDiscipline, setSelectedDiscipline] = useState<DisciplineItem | null>(null);
  const [catalogTab, setCatalogTab] = useState<'all' | 'exit' | 'model'>('all');

  const [mocks, setMocks] = useState<readonly MockExamItem[]>([]);
  const [blueprintModules, setBlueprintModules] = useState<readonly BlueprintModuleItem[]>([]);
  const [lockedExamTitle, setLockedExamTitle] = useState<string | null>(null);
  const [freeMocksRemaining, setFreeMocksRemaining] = useState<number>(1);
  const [freeTutorRemaining, setFreeTutorRemaining] = useState<number>(1);
  const [hasActivePass, setHasActivePass] = useState<boolean>(false);
  const [activeEntitlement, setActiveEntitlement] = useState<EntitlementItem | null>(null);
  const [hasExpiredPass, setHasExpiredPass] = useState<boolean>(false);
  const [checkoutOrderId, setCheckoutOrderId] = useState<string | null>(null);
  const checkoutAfterAuthRef = useRef(false);
  const [transientCheckoutAuth, setTransientCheckoutAuth] = useState<{
    readonly accessToken: string;
    readonly disciplineId: string | null;
  } | null>(() => {
    const token = loadTransientCheckoutToken();
    return token !== null ? { accessToken: token, disciplineId: null } : null;
  });
  const [mocksLoading, setMocksLoading] = useState<boolean>(false);
  const [mocksLoaded, setMocksLoaded] = useState<boolean>(false);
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
  const upgradeCardRef = useRef<HTMLDivElement | null>(null);
  const attemptErrorRef = useRef<HTMLDivElement | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<ActiveAttemptSession | null>(() =>
    loadActiveAttemptSession(),
  );
  const [reviewAttemptId, setReviewAttemptId] = useState<string | null>(null);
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
    void syncDeviceFingerprintBackup();
  }, []);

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

  const examCatalog = useMemo(() => groupDepartmentExams(mocks), [mocks]);
  const exitExamCount = countExitExams(mocks);
  const modelExamCount = countModelExams(mocks);

  const navigate = useCallback((nextRoute: AppRoute, replaceCurrent = false): void => {
    const currentRoute = currentRouteRef.current;
    if (currentRoute !== nextRoute && !replaceCurrent) {
      routeHistoryRef.current.push(currentRoute);
      setCanGoBack(true);
    }
    currentRouteRef.current = nextRoute;
    setRequestedRoute(nextRoute);
    if (typeof window !== 'undefined') {
      const targetPath = pathnameForRoute(nextRoute);
      if (window.location.pathname !== targetPath) {
        if (replaceCurrent) {
          window.history.replaceState(null, '', targetPath);
        } else {
          window.history.pushState(null, '', targetPath);
        }
      }
    }
  }, []);

  const navigateBack = useCallback((): void => {
    if (routeHistoryRef.current.length > 0 && typeof window !== 'undefined') {
      window.history.back();
      return;
    }

    routeHistoryRef.current = [];
    setCanGoBack(false);
    navigate(session !== null ? 'home' : 'login', true);
  }, [navigate, session]);

  useEffect(() => {
    void syncDeviceFingerprintBackup();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = (): void => {
      const nextRoute = routeFromPathname(window.location.pathname);
      const currentRoute = currentRouteRef.current;
      if (currentRoute !== nextRoute) {
        const previousRoute = routeHistoryRef.current.at(-1);
        if (previousRoute === nextRoute) {
          routeHistoryRef.current.pop();
        } else {
          routeHistoryRef.current.push(currentRoute);
        }
        setCanGoBack(routeHistoryRef.current.length > 0);
      }
      currentRouteRef.current = nextRoute;
      setRequestedRoute(nextRoute);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || isPlayTwa) return undefined;
    const onBeforeInstallPrompt = (event: Event): void => {
      event.preventDefault();
      setInstallPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = (): void => {
      setInstallPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [isPlayTwa]);

  const handleInstallApp = useCallback(async (): Promise<void> => {
    if (installPromptEvent === null) return;
    await installPromptEvent.prompt();
    const choice = await installPromptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPromptEvent(null);
    }
  }, [installPromptEvent]);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleToggleTheme = useCallback((): void => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      saveStoredTheme(next);
      return next;
    });
  }, []);

  const needsOnboarding = session !== null && session.user.disciplineId === null;

  const activeRoute: AppRoute =
    requestedRoute === 'about'
      ? 'about'
      : requestedRoute === 'help'
        ? 'help'
        : requestedRoute === 'terms'
          ? 'terms'
          : requestedRoute === 'privacy'
            ? 'privacy'
            : requestedRoute === 'delete-account'
              ? 'delete-account'
              : session === null
                ? !isPlayTwa && requestedRoute === 'checkout'
                  ? 'checkout'
                  : !isPlayTwa && requestedRoute === 'checkout-status'
                    ? 'checkout-status'
                    : 'login'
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

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const withTokenRefresh = useCallback(
    async <T,>(fn: (accessToken: string) => Promise<T>): Promise<T> => {
      try {
        return await refreshCoordinator.execute({
          getLatestSession: () => sessionRef.current,
          onSessionUpdated: (nextSession) => {
            sessionRef.current = nextSession;
            saveStoredSession(nextSession);
            setSession(nextSession);
          },
          onRefreshFailed: () => {
            sessionRef.current = null;
            saveStoredSession(null);
            setSession(null);
            routeHistoryRef.current = [];
            setCanGoBack(false);
            navigate('login', true);
          },
          refreshSession: async (failedSession) => {
            const refreshed = await apiClient.refreshTokens({
              refreshToken: failedSession.refreshToken,
              deviceFingerprint: getOrCreateDeviceFingerprint(),
            });
            return {
              accessToken: refreshed.accessToken,
              refreshToken: refreshed.refreshToken,
              user: failedSession.user,
            };
          },
          isAuthError: (err) => err instanceof ClientRequestError && err.requiresReauth,
          isRefreshRejectedError: (err) =>
            err instanceof ClientRequestError &&
            (err.requiresReauth || err.status === 401 || err.status === 403),
          runRequest: fn,
        });
      } catch (err: unknown) {
        if (
          err instanceof Error &&
          (err.message === 'Missing session' || err.message === 'Refresh failed')
        ) {
          throw new ClientRequestError('Please sign in again.');
        }
        throw err;
      }
    },
    [apiClient, navigate, refreshCoordinator],
  );

  const loadMocks = useCallback(async (): Promise<void> => {
    if (session === null || session.user.disciplineId === null) {
      setMocks([]);
      setMocksLoaded(false);
      setMocksError(null);
      setActiveEntitlement(null);
      setHasExpiredPass(false);
      return;
    }

    setMocksLoading(true);
    setMocksLoaded(false);
    setMocksError(null);
    try {
      const [mocksResponse, entitlementsResponse, blueprintModulesResponse] = await withTokenRefresh((token) =>
        Promise.all([
          apiClient.listMocks(token, session.user.disciplineId ?? undefined),
          apiClient.getMyEntitlements(token),
          session.user.disciplineId !== null
            ? apiClient.listBlueprintModules(token, session.user.disciplineId)
            : Promise.resolve({ modules: [] as readonly BlueprintModuleItem[] }),
        ]),
      );
      setMocks(mocksResponse.mocks);
      setBlueprintModules(blueprintModulesResponse.modules);
      setMocksLoaded(true);
      setFreeMocksRemaining(entitlementsResponse.freeMocksRemaining);
      setFreeTutorRemaining(entitlementsResponse.freeTutorRemaining);
      const currentActive = entitlementsResponse.active[0] ?? null;
      setActiveEntitlement(currentActive);
      setHasActivePass(currentActive !== null || mocksResponse.hasActivePass);
      setHasExpiredPass(currentActive === null && entitlementsResponse.expired.length > 0);
    } catch (err: unknown) {
      setMocksLoaded(false);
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
        setReadinessError('Connect to the internet to view your study progress.');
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
    if (session === null || session.user.disciplineId === null) {
      setSelectedDiscipline(null);
      setMocks([]);
      setOfflineSnapshot(null);
      setReadiness(null);
      setReadinessError(null);
      setReadinessIsCached(false);
      return;
    }

    let cancelled = false;
    void apiClient
      .listDisciplines(false)
      .then((disciplines) => {
        if (cancelled) return;
        setSelectedDiscipline(disciplines.find((d) => d.id === session.user.disciplineId) ?? null);
      })
      .catch(() => {
        // Non-blocking summary enrichment; remains usable offline.
      });

    void loadMocks();
    void loadOfflineState();
    void loadReadiness();

    return () => {
      cancelled = true;
    };
  }, [apiClient, loadMocks, loadOfflineState, loadReadiness, session]);

  useEffect(() => {
    if (session === null || activeAttempt !== null || requestedRoute !== 'exam') return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('mockId') ?? params.get('examId');
    if (targetId === null) return;
    const target = mocks.find((mock) => mock.id === targetId);
    if (target === undefined || hasActivePass || isFreeExitMock(target)) return;
    setLockedExamTitle(target.title);
    navigate('checkout');
  }, [activeAttempt, hasActivePass, mocks, navigate, requestedRoute, session]);

  const withCheckoutToken = useCallback(
    async <T,>(fn: (accessToken: string) => Promise<T>): Promise<T> => {
      if (session !== null) {
        return withTokenRefresh(fn);
      }
      if (transientCheckoutAuth === null) {
        throw new ClientRequestError('Please sign in to continue.', {
          status: 401,
          code: 'UNAUTHORIZED',
        });
      }
      try {
        return await fn(transientCheckoutAuth.accessToken);
      } catch (err: unknown) {
        if (err instanceof ClientRequestError && err.status === 401) {
          saveTransientCheckoutToken(null);
          setTransientCheckoutAuth(null);
        }
        throw err;
      }
    },
    [session, transientCheckoutAuth, withTokenRefresh],
  );

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      session === null ||
      !isOnline ||
      activeRoute === 'exam'
    ) {
      return undefined;
    }

    const refreshOnReturn = (): void => {
      if (document.visibilityState === 'visible') {
        void loadMocks();
      }
    };
    const handleFocus = (): void => {
      void loadMocks();
    };

    document.addEventListener('visibilitychange', refreshOnReturn);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', refreshOnReturn);
      window.removeEventListener('focus', handleFocus);
    };
  }, [activeRoute, isOnline, loadMocks, session]);

  const handleSignedIn = useCallback(
    (nextSession: AuthSession): void => {
      refreshCoordinator.reset();
      sessionRef.current = nextSession;
      saveStoredSession(nextSession);
      setSession(nextSession);
      saveActiveAttemptSession(null);
      setActiveAttempt(null);
      setReviewAttemptId(null);
      setUpgradePrompt(null);
      const postAuthRoute = resolvePostAuthRoute({
        hasDiscipline: nextSession.user.disciplineId !== null,
        returnToCheckout: checkoutAfterAuthRef.current,
      });
      if (postAuthRoute !== 'onboarding') {
        checkoutAfterAuthRef.current = false;
      }
      navigate(postAuthRoute);
    },
    [navigate],
  );

  const handleSignOut = useCallback((): void => {
    const current = session;
    checkoutAfterAuthRef.current = false;
    refreshCoordinator.reset();
    sessionRef.current = null;
    offlineStudy.clearMemoryCache();
    saveStoredSession(null);
    saveStoredCheckoutOrder(null);
    saveActiveAttemptSession(null);
    setSession(null);
    setActiveAttempt(null);
    setReviewAttemptId(null);
    setOfflineSnapshot(null);
    setUpgradePrompt(null);
    setActiveEntitlement(null);
    setHasActivePass(false);
    setHasExpiredPass(false);
    setCheckoutOrderId(null);
    setReadiness(null);
    setReadinessError(null);
    setReadinessIsCached(false);
    routeHistoryRef.current = [];
    setCanGoBack(false);
    navigate('login', true);
    if (current !== null) {
      void apiClient.logout(current.accessToken, current.refreshToken).catch(() => {
        // Local session already cleared.
      });
    }
  }, [apiClient, navigate, offlineStudy, session]);

  const handleSaveProfile = useCallback(
    async (payload: { readonly disciplineId: string }): Promise<void> => {
      const updatedUser = await withTokenRefresh((token) =>
        apiClient.updateProfile(token, payload),
      );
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
      const postAuthRoute = resolvePostAuthRoute({
        hasDiscipline: updatedUser.disciplineId !== null,
        returnToCheckout: checkoutAfterAuthRef.current,
      });
      if (postAuthRoute !== 'onboarding') {
        checkoutAfterAuthRef.current = false;
      }
      navigate(postAuthRoute);
    },
    [apiClient, navigate, withTokenRefresh],
  );

  useEffect(() => {
    if (upgradePrompt !== null) {
      upgradeCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [upgradePrompt]);

  useEffect(() => {
    if (attemptError !== null) {
      attemptErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [attemptError]);

  const handleStartOfflineAttempt = useCallback(
    async (
      mode: ExamAttemptMode,
      mockExamId?: string,
      blueprintModuleId?: string,
      options?: { readonly onError?: (message: string) => void },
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
        let errorMessage = 'Could not start offline study right now.';
        if (err instanceof OfflineAccessLockedError) {
          errorMessage = err.userMessage;
          void loadOfflineState();
        } else if (err instanceof Error) {
          errorMessage = err.message;
        }
        setOfflineError(errorMessage);
        options?.onError?.(errorMessage);
      } finally {
        setStartingAttempt(false);
      }
    },
    [deviceFingerprint, deviceId, loadOfflineState, navigate, offlineStudy, session],
  );

  const handleStartAttempt = useCallback(
    async (
      mode: ExamAttemptMode,
      mockExamId?: string,
      mockTitle?: string,
      blueprintModuleId?: string,
    ): Promise<void> => {
      const effectiveOnline =
        isOnline && (typeof navigator === 'undefined' || navigator.onLine !== false);
      const launchRoute = decideAttemptLaunchRoute({
        isOnline: effectiveOnline,
        offlineSnapshot,
        mode,
        mockExamId,
        blueprintModuleId,
      });

      if (launchRoute.target === 'offline') {
        await handleStartOfflineAttempt(
          launchRoute.mode,
          launchRoute.mockExamId,
          launchRoute.blueprintModuleId,
          { onError: setAttemptError },
        );
        return;
      }

      if (launchRoute.target === 'unavailable') {
        setUpgradePrompt(null);
        setAttemptError(launchRoute.message);
        return;
      }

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
            const lockedMock =
              mockExamId !== undefined ? mocks.find((mock) => mock.id === mockExamId) : undefined;
            if (lockedMock !== undefined && !hasActivePass && !isFreeExitMock(lockedMock)) {
              setLockedExamTitle(lockedMock.title);
              navigate('checkout');
              return;
            }
            setUpgradePrompt({
              reason: mode === 'TUTOR' ? 'practice_mode' : 'free_limit',
              message: err.userMessage,
            });
            return;
          }
          setAttemptError(err.userMessage);
          return;
        }
        const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        if (browserOffline || !isOnline) {
          const fallbackRoute = decideAttemptLaunchRoute({
            isOnline: false,
            offlineSnapshot,
            mode,
            mockExamId,
            blueprintModuleId,
          });
          if (fallbackRoute.target === 'offline') {
            await handleStartOfflineAttempt(
              fallbackRoute.mode,
              fallbackRoute.mockExamId,
              fallbackRoute.blueprintModuleId,
              { onError: setAttemptError },
            );
            return;
          }
          if (fallbackRoute.target === 'unavailable') {
            setAttemptError(fallbackRoute.message);
            return;
          }
        }
        setAttemptError('Connection is slow. Please try again.');
      } finally {
        setStartingAttempt(false);
      }
    },
    [
      apiClient,
      handleStartOfflineAttempt,
      isOnline,
      loadMocks,
      navigate,
      offlineSnapshot,
      withTokenRefresh,
    ],
  );

  const openExamCheckout = useCallback(
    (mock: MockExamItem): void => {
      setUpgradePrompt(null);
      setAttemptError(null);
      setLockedExamTitle(mock.title);
      navigate('checkout');
    },
    [navigate],
  );

  const handleAttemptCompleted = useCallback(
    (completedAttemptId: string): void => {
      saveActiveAttemptSession(null);
      setActiveAttempt(null);
      setReviewAttemptId(completedAttemptId);
      navigate('review', true);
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

  const handlePracticeTopic = useCallback(
    (blueprintModuleId: string, topicTitle: string): void => {
      void handleStartAttempt('TUTOR', undefined, `Practice: ${topicTitle}`, blueprintModuleId);
    },
    [handleStartAttempt],
  );

  const effectiveDataSaver = useMemo(
    () =>
      resolveEffectiveDataSaver({
        profilePref: session?.user.dataSaverPref ?? false,
        localOverride: null,
      }),
    [session?.user.dataSaverPref],
  );
  const freeTrialSummary = '1 free Exit Mock (timed + practice)';
  const publishedExamSetCount =
    !mocksLoading && mocksLoaded && mocksError === null ? mocks.length : undefined;
  const examsHaveLoaded = mocksLoaded && mocksError === null;
  const totalQuestions = examsHaveLoaded ? totalQuestionCount(mocks) : null;
  const firstFreeMock = examsHaveLoaded ? (selectFreePreviewMock(mocks) ?? undefined) : undefined;
  const firstStudyMode: ExamAttemptMode = 'TIMED';
  const canStartFreeStudy = !hasActivePass && firstFreeMock !== undefined && activeAttempt === null;

  const freeTrialGuidance =
    firstFreeMock !== undefined
      ? `Your department includes 1 free Exit Mock Exam (${firstFreeMock.questionCount} questions). Try it in timed or Practice Mode; every other exam unlocks with Full Access.`
      : 'Your free Exit Mock preview is not available for this department yet. Pay once to unlock every exam and Practice Mode.';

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
      canGoBack={canGoBack}
      isAuthenticated={session !== null}
      isAdmin={isAdminRole(session?.user.role)}
      isTimedExamActive={isTimedExamActive}
      isOffline={!isOnline || activeAttempt?.isOffline === true}
      dataSaverActive={effectiveDataSaver.enabled}
      hideChrome={activeRoute === 'exam'}
      canInstallApp={!isPlayTwa && installPromptEvent !== null}
      onInstallApp={() => void handleInstallApp()}
      showUnlockPassCta={!isPlayTwa && (session === null || !hasActivePass)}
      onOpenShowcase={() => setShowcaseOpen(true)}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      onNavigate={navigate}
      onBack={navigateBack}
      onSignOut={session !== null ? handleSignOut : undefined}
    >
      {swUpdate.showPrompt && !isAttemptInProgress && (
        <SwUpdateBanner
          isApplying={swUpdate.isApplying}
          onReload={() => void swUpdate.applyUpdate()}
          onDismiss={swUpdate.dismissUpdate}
        />
      )}
      {activeRoute === 'about' && (
        <LazyPage>
          <AboutPage
            isAuthenticated={session !== null}
            onBack={() => navigate(session !== null ? 'home' : 'login')}
            onOpenHelp={() => navigate('help')}
          />
        </LazyPage>
      )}

      {activeRoute === 'help' && (
        <LazyPage>
          <HelpPage
            isAuthenticated={session !== null}
            onBack={() => navigate(session !== null ? 'home' : 'login')}
            onOpenDeleteAccount={() => navigate('delete-account')}
          />
        </LazyPage>
      )}

      {(activeRoute === 'terms' || activeRoute === 'privacy') && (
        <LazyPage>
          <LegalPage
            kind={activeRoute}
            isAuthenticated={session !== null}
            onBack={() => navigate(session !== null ? 'home' : 'login')}
          />
        </LazyPage>
      )}

      {activeRoute === 'delete-account' && (
        <LazyPage>
          <DeleteAccountPage
            apiClient={apiClient}
            session={session}
            withTokenRefresh={withTokenRefresh}
            onAccountDeleted={handleSignOut}
            onBack={() => navigate(session !== null ? 'home' : 'login')}
          />
        </LazyPage>
      )}

      {activeRoute === 'login' && (
        <LoginPage
          apiClient={apiClient}
          initialMode={loginPreferredMode}
          onSignedIn={handleSignedIn}
          onOpenTerms={() => navigate('terms')}
          onOpenHelp={() => navigate('help')}
        />
      )}

      {activeRoute === 'onboarding' && session !== null && (
        <LazyPage>
          <OnboardingPage
            apiClient={apiClient}
            user={session.user}
            isFirstSetup={needsOnboarding}
            onSaveProfile={handleSaveProfile}
            onCancel={!needsOnboarding ? () => navigate('home') : undefined}
          />
        </LazyPage>
      )}

      {activeRoute === 'exam' && session !== null && activeAttempt !== null && (
        <LazyPage>
          <ExamPlayerPage
            apiClient={apiClient}
            attempt={activeAttempt}
            dataSaverPref={effectiveDataSaver.enabled}
            offlineAccess={offlineAccess}
            withTokenRefresh={withTokenRefresh}
            onAttemptCompleted={handleAttemptCompleted}
            onExitToPrevious={() => {
              saveActiveAttemptSession(null);
              setActiveAttempt(null);
              navigateBack();
            }}
          />
        </LazyPage>
      )}

      {activeRoute === 'review' && session !== null && reviewAttemptId !== null && (
        <LazyPage>
          <ExamReviewPage
            apiClient={apiClient}
            attemptId={reviewAttemptId}
            dataSaverPref={effectiveDataSaver.enabled}
            offlineAccess={offlineAccess}
            showUpgradeCta={!isPlayTwa && !hasActivePass}
            onOpenShowcase={() => setShowcaseOpen(true)}
            withTokenRefresh={withTokenRefresh}
            onBackHome={() => {
              setReviewAttemptId(null);
              navigateBack();
            }}
          />
        </LazyPage>
      )}

      {activeRoute === 'checkout' &&
        (isPlayTwa ? (
          <section className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Account Access</h1>
            <p className="text-[1rem] leading-[1.5] text-muted">
              Payment is not available inside the Play Store app. If your account already has Full
              Access on Exit_Pass, tap Check Account Status below.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={mocksLoading}
                onClick={() => void loadMocks()}
                className="ep-btn-primary px-4 text-[0.875rem]"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${mocksLoading ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{mocksLoading ? 'Checking...' : 'Check Account Status'}</span>
              </button>
              <button type="button" onClick={() => navigate('home')} className="ep-btn-nav">
                Back to Home
              </button>
            </div>
          </section>
        ) : (
          <LazyPage>
            <CheckoutPage
              apiClient={apiClient}
              isAuthenticated={session !== null || transientCheckoutAuth !== null}
              disciplineId={
                session?.user.disciplineId ?? transientCheckoutAuth?.disciplineId ?? null
              }
              hasActivePass={hasActivePass}
              lockedExamTitle={lockedExamTitle}
              withTokenRefresh={withCheckoutToken}
              onCheckoutAuthenticated={(accessToken, disciplineId) => {
                saveTransientCheckoutToken(accessToken);
                setTransientCheckoutAuth({ accessToken, disciplineId });
              }}
              onOrderStarted={(orderId) => {
                setCheckoutOrderId(orderId);
                navigate('checkout-status');
              }}
              onBackHome={() => navigate(session !== null ? 'home' : 'login')}
            />
          </LazyPage>
        ))}

      {window.location.pathname === '/admin/payments' && (
        <LazyPage>
          <AdminPaymentsPage withTokenRefresh={withCheckoutToken} />
        </LazyPage>
      )}

      {activeRoute === 'checkout-status' &&
        (isPlayTwa ? (
          <section className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Account Access</h1>
            <p className="text-[1rem] leading-[1.5] text-muted">
              {hasActivePass
                ? 'Your Full Access is active. All exams and Practice Mode are unlocked.'
                : 'Your account does not show Full Access yet. Tap Check Account Status after paying.'}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={mocksLoading}
                onClick={() => void loadMocks()}
                className="ep-btn-primary px-4 text-[0.875rem]"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${mocksLoading ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{mocksLoading ? 'Checking...' : 'Check Account Status'}</span>
              </button>
              <button type="button" onClick={() => navigate('home')} className="ep-btn-nav">
                Back to Home
              </button>
            </div>
          </section>
        ) : (
          <LazyPage>
            <CheckoutStatusPage
              apiClient={apiClient}
              initialOrderId={checkoutOrderId}
              withTokenRefresh={withCheckoutToken}
              onPassActivated={() => {
                if (session !== null) {
                  void loadMocks();
                }
              }}
              onRetryCheckout={() => navigate('checkout')}
              onBackHome={() => {
                setCheckoutOrderId(null);
                if (session !== null) {
                  navigate('home');
                  void loadMocks();
                } else {
                  saveTransientCheckoutToken(null);
                  setTransientCheckoutAuth(null);
                  navigate('login');
                }
              }}
            />
          </LazyPage>
        ))}

      {activeRoute === 'readiness' && session !== null && (
        <LazyPage>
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
            isCompanionMode={isPlayTwa}
            refreshingStatus={mocksLoading}
            showUpgradeCta={!isPlayTwa && !hasActivePass}
            onRefresh={() => void loadReadiness()}
            onPracticeTopic={handlePracticeTopic}
            onStartCheckout={() => navigate('checkout')}
            onOpenShowcase={() => setShowcaseOpen(true)}
            onRefreshStatus={() => void loadMocks()}
            onDismissUpgrade={() => setUpgradePrompt(null)}
            onBackHome={() => navigate('home')}
          />
        </LazyPage>
      )}

      {activeRoute === 'admin' && session !== null && (
        <LazyPage>
          <AdminPage
            apiClient={apiClient}
            userRole={session.user.role}
            withTokenRefresh={withTokenRefresh}
            onCatalogChanged={() => void loadMocks()}
            onBackHome={() => navigate('home')}
          />
        </LazyPage>
      )}

      {activeRoute === 'home' && session !== null && (
        <div className="space-y-4 sm:space-y-6">
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-[0.9375rem] leading-[1.4]">
                {hasActivePass ? (
                  <span className="font-semibold text-success">
                    Full Access Active — All exams and Practice Mode unlocked
                  </span>
                ) : hasExpiredPass ? (
                  <>
                    <span className="font-semibold text-warning">Full Access Ended</span> —{' '}
                    {freeMocksRemaining > 0 || freeTutorRemaining > 0
                      ? `${freeTrialSummary} still available`
                      : 'Pay once to unlock all exams & Practice'}
                  </>
                ) : (
                  <span className="font-semibold text-text">Free trials: {freeTrialSummary}</span>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-[0.875rem] text-muted">
                {publishedExamSetCount !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-alt px-2 py-0.5 font-semibold text-text">
                    <BookOpen
                      className="h-3.5 w-3.5 text-primary"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    {publishedExamSetCount} {publishedExamSetCount === 1 ? 'exam' : 'exams'}{' '}
                    available
                  </span>
                )}
                <span>{selectedDiscipline?.name ?? 'Your Department'}</span>
                <button
                  type="button"
                  onClick={() => navigate('onboarding')}
                  className="ep-btn-chip"
                >
                  {!isAdminRole(session.user.role) &&
                  (session.user.disciplineSwitchesUsed ?? 0) >= 1
                    ? 'Locked'
                    : 'Change'}
                </button>
              </div>
            </div>

            {!hasActivePass && !isPlayTwa && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={() => navigate('checkout')}
                  className="ep-btn-primary w-full shrink-0 px-4 text-[0.9375rem] sm:w-auto"
                >
                  <CreditCard className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {publishedExamSetCount === 0 ? 'Check Exam Availability' : 'Unlock Full Access'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowcaseOpen(true)}
                  className="ep-link justify-center px-1 sm:justify-start"
                >
                  View plans
                </button>
              </div>
            )}

            {!hasActivePass && isPlayTwa && (
              <button
                type="button"
                disabled={mocksLoading}
                onClick={() => void loadMocks()}
                className="ep-btn-secondary w-full shrink-0 px-4 text-[0.875rem] sm:w-auto"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${mocksLoading ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{mocksLoading ? 'Checking...' : 'Check Account Status'}</span>
              </button>
            )}
          </section>

          {!hasActivePass && examsHaveLoaded && mocks.length > 0 && (
            <section
              aria-labelledby="department-value-heading"
              className="rounded-xl border border-primary bg-[var(--ep-color-info-bg)] p-4 sm:p-5"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[0.75rem] font-bold uppercase tracking-wide text-primary">
                    Department value
                  </p>
                  <h2
                    id="department-value-heading"
                    className="mt-1 text-[1.125rem] font-semibold text-text"
                  >
                    {exitExamCount} Exit Exams · {modelExamCount} Model Exams · {totalQuestions}{' '}
                    practice questions
                  </h2>
                  <p className="mt-1 text-[0.875rem] text-text">
                    Your department subscription includes every Exit and Model exam below. One Exit
                    Mock Exam is free to try in timed and Practice Mode.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('checkout')}
                  className="ep-btn-primary w-full shrink-0 sm:w-auto"
                >
                  <CreditCard className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Unlock All Exams</span>
                </button>
              </div>
            </section>
          )}

          {mocksLoaded &&
            mocksError === null &&
            canStartFreeStudy &&
            firstFreeMock !== undefined &&
            activeAttempt === null && (
              <section
                aria-labelledby="start-studying-heading"
                className="flex flex-col gap-4 rounded-xl border border-primary bg-[var(--ep-color-info-bg)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="min-w-0">
                  <p className="text-[0.8125rem] font-bold uppercase tracking-wide text-primary">
                    Start here · Free Exit Mock
                  </p>
                  <h2
                    id="start-studying-heading"
                    className="mt-1 text-[1.125rem] font-semibold text-text"
                  >
                    Try your department free sample
                  </h2>
                  <p className="mt-1 text-[0.9375rem] text-text">
                    {firstFreeMock.title} · {firstFreeMock.questionCount} questions ·{' '}
                    {firstFreeMock.durationMinutes} minutes
                  </p>
                  <p className="mt-1 text-[0.875rem] text-muted">
                    This is your department’s free Exit Mock. Launch it in timed exam mode or
                    Practice Mode to see answers and explanations. Every other exam unlocks with
                    Full Access.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
                  <button
                    type="button"
                    disabled={startingAttempt}
                    onClick={() =>
                      void handleStartAttempt(firstStudyMode, firstFreeMock.id, firstFreeMock.title)
                    }
                    className="ep-btn-primary w-full sm:w-auto"
                  >
                    <Play className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{startingAttempt ? 'Starting...' : 'Start free timed exam'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={startingAttempt}
                    onClick={() =>
                      void handleStartAttempt('TUTOR', firstFreeMock.id, firstFreeMock.title)
                    }
                    className="ep-btn-secondary w-full sm:w-auto"
                  >
                    <BookCheck
                      className="h-5 w-5 shrink-0 text-primary"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>{startingAttempt ? 'Starting...' : 'Practice mode (free)'}</span>
                  </button>
                </div>
              </section>
            )}

          {upgradePrompt !== null && (
            <div ref={upgradeCardRef}>
              <SeasonPassUpgradeCard
                reason={upgradePrompt.reason}
                customMessage={upgradePrompt.message}
                publishedExamSetCount={publishedExamSetCount}
                isCompanionMode={isPlayTwa}
                refreshingStatus={mocksLoading}
                onStartCheckout={() => navigate('checkout')}
                onLearnMore={!isPlayTwa ? () => setShowcaseOpen(true) : undefined}
                onRefreshStatus={() => void loadMocks()}
                onDismiss={() => setUpgradePrompt(null)}
              />
            </div>
          )}

          {upgradePrompt === null &&
            !hasActivePass &&
            ((freeMocksRemaining === 0 && freeTutorRemaining === 0) || hasExpiredPass) && (
              <SeasonPassUpgradeCard
                reason={hasExpiredPass ? 'pass_ended' : 'free_limit'}
                publishedExamSetCount={publishedExamSetCount}
                isCompanionMode={isPlayTwa}
                refreshingStatus={mocksLoading}
                onStartCheckout={() => navigate('checkout')}
                onLearnMore={!isPlayTwa ? () => setShowcaseOpen(true) : undefined}
                onRefreshStatus={() => void loadMocks()}
              />
            )}

          {activeAttempt !== null && (
            <section
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary bg-[var(--ep-color-info-bg)] p-4"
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
                className="ep-btn-primary px-4 text-[0.875rem]"
              >
                Resume
              </button>
            </section>
          )}

          {attemptError !== null && (
            <div
              ref={attemptErrorRef}
              role="alert"
              className="rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.875rem] text-danger"
            >
              {attemptError}
            </div>
          )}

          <div
            className={
              isDesktop ? 'grid grid-cols-[1.35fr_1fr] items-start gap-6' : 'space-y-4 sm:space-y-6'
            }
          >
            <section aria-labelledby="mock-exams-heading" className="ep-card">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <p className="text-[0.75rem] font-bold uppercase tracking-wide text-primary">
                    Your department catalog
                  </p>
                  <h2
                    id="mock-exams-heading"
                    className="mt-1 text-[1.25rem] font-semibold text-text"
                  >
                    Exams &amp; Practice
                  </h2>
                  <p className="mt-2 text-[0.9375rem] font-semibold text-text">
                    {examsHaveLoaded
                      ? `${mocks.length} ${mocks.length === 1 ? 'exam is' : 'exams are'} available in ${
                          selectedDiscipline?.name ?? 'your department'
                        } — ${totalQuestions} ${totalQuestions === 1 ? 'question' : 'questions'} in total`
                      : mocksError !== null
                        ? 'Could not load your department exams.'
                        : 'Loading your department exams...'}
                  </p>
                  {examsHaveLoaded && mocks.length > 0 && (
                    <p className="mt-0.5 text-[0.8125rem] text-muted">
                      {countFreeEligibleExams(mocks)} free preview · {countPaidExams(mocks)} locked
                      with Full Access
                    </p>
                  )}
                  <p className="mt-1 text-[0.875rem] text-muted">
                    {mocksError !== null
                      ? 'Check your connection and tap Retry below to try again.'
                      : !examsHaveLoaded
                        ? 'Checking which exams are available for your department.'
                        : hasActivePass
                          ? 'Full Access is active. Every exam and Practice Mode is unlocked.'
                          : freeTrialGuidance}
                  </p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 min-w-0 flex-1">
                    <div className="rounded-lg border border-border bg-surface-alt px-4 py-3 sm:flex-none flex-1">
                      <p className="text-[1.75rem] font-bold leading-none text-text">
                        {examsHaveLoaded ? mocks.length : '—'}
                      </p>
                      <p className="mt-1 text-[0.8125rem] text-muted">exams available</p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface-alt px-4 py-3 sm:flex-none flex-1">
                      <p className="text-[1.75rem] font-bold leading-none text-text">
                        {examsHaveLoaded ? totalQuestions : '—'}
                      </p>
                      <p className="mt-1 text-[0.8125rem] text-muted">questions total</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={startingAttempt}
                    onClick={() => void handleStartAttempt('TUTOR')}
                    className="ep-btn-secondary w-full text-[0.875rem] sm:w-auto"
                  >
                    <BookCheck
                      className="h-5 w-5 shrink-0 text-primary"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>Practice Questions</span>
                  </button>
                </div>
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
                    className="ep-btn-secondary"
                  >
                    <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {!mocksLoading && mocksError === null && mocks.length === 0 && (
                <p className="mt-4 rounded-md border border-border bg-surface-alt p-4 text-[0.875rem] text-muted">
                  No practice exams are available for this department yet. Please check back soon.
                  Full Access checkout will open when exams are added.
                </p>
              )}

              {!mocksLoading && mocksError === null && mocks.length > 0 && (
                <div className="mt-5 space-y-6">
                  <div
                    role="tablist"
                    aria-label="Filter exams by type"
                    className="flex flex-wrap gap-1 rounded-lg border border-border bg-surface-alt p-1"
                  >
                    {(
                      [
                        { id: 'all', label: 'All', count: mocks.length },
                        { id: 'exit', label: 'Exit Exams', count: exitExamCount },
                        { id: 'model', label: 'Model Exams', count: modelExamCount },
                      ] as const
                    ).map((tab) => {
                      const isActive = catalogTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setCatalogTab(tab.id)}
                          className={`min-h-[40px] flex-1 rounded-md px-3 text-[0.875rem] font-semibold transition-colors sm:flex-none ${
                            isActive
                              ? 'bg-surface text-primary shadow-sm'
                              : 'text-muted hover:text-text'
                          }`}
                        >
                          {tab.label}
                          <span className="ml-1 text-[0.75rem] font-bold">{tab.count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {[
                    { id: 'exit-exams', title: 'Exit Exams', groups: examCatalog.exitExams },
                    { id: 'model-exams', title: 'Model Exams', groups: examCatalog.modelExams },
                  ]
                    .filter(
                      (section) =>
                        catalogTab === 'all' ||
                        (catalogTab === 'exit' && section.id === 'exit-exams') ||
                        (catalogTab === 'model' && section.id === 'model-exams'),
                    )
                    .map((section) => (
                      <section key={section.id} aria-labelledby={`${section.id}-heading`}>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h3
                            id={`${section.id}-heading`}
                            className="text-[1.125rem] font-semibold text-text"
                          >
                            {section.title}
                          </h3>
                          <span className="text-[0.8125rem] text-muted">
                            {section.groups.reduce((count, group) => count + group.mocks.length, 0)}{' '}
                            {section.groups.reduce(
                              (count, group) => count + group.mocks.length,
                              0,
                            ) === 1
                              ? 'exam'
                              : 'exams'}
                          </span>
                        </div>
                        {section.groups.length === 0 ? (
                          <p className="mt-2 text-[0.875rem] text-muted">
                            No {section.title.toLowerCase()} are available for this department yet.
                          </p>
                        ) : (
                          <div className="mt-2 space-y-2">
                            {section.groups.map((group) => {
                              const yearLabel =
                                group.year === null ? 'Year not specified' : String(group.year);
                              return (
                                <section key={yearLabel} className="mt-3 space-y-2">
                                  <h4 className="text-[0.9375rem] font-semibold text-text">
                                    {yearLabel}
                                  </h4>
                                  <ul className="mt-1 space-y-3">
                                    {group.mocks.map((mock) => (
                                      <ExamCatalogCard
                                        key={mock.id}
                                        mock={mock}
                                        context={{
                                          hasActivePass,
                                          freeMocksRemaining,
                                          freeTutorRemaining,
                                        }}
                                        starting={startingAttempt}
                                        onStart={(mode, exam) =>
                                          void handleStartAttempt(mode, exam.id, exam.title)
                                        }
                                        onUnlock={openExamCheckout}
                                      />
                                    ))}
                                  </ul>
                                </section>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    ))}
                </div>
              )}
            </section>

            {!mocksLoading && blueprintModules.length > 0 && (
              <section aria-labelledby="practice-sets-heading" className="ep-card mt-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h2 id="practice-sets-heading" className="text-[1.125rem] font-semibold text-text">
                      MoE Blueprint Topic Drills
                    </h2>
                    <p className="mt-1 text-[0.8125rem] text-muted">
                      Train on each official Ministry of Education (MoE) blueprint domain separately—with instant feedback and step-by-step explanations after every question.
                    </p>
                  </div>
                  <span className="text-[0.8125rem] text-muted">
                    {blueprintModules.length} topic{blueprintModules.length === 1 ? '' : 's'}
                  </span>
                </div>
                <ul className="mt-3 space-y-3">
                  {blueprintModules.map((module) => (
                    <PracticeSetCard
                      key={module.id}
                      module={module}
                      hasActivePass={hasActivePass}
                      starting={startingAttempt}
                      onStartPractice={(m) => {
                        void handleStartAttempt('TUTOR', undefined, `Practice: ${m.title}`, m.id);
                      }}
                      onUnlock={() => navigate('checkout')}
                    />
                  ))}
                </ul>
              </section>
            )}

            <div className="space-y-4 sm:space-y-6">
              <section aria-labelledby="offline-study-heading" className="ep-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        id="offline-study-heading"
                        className="text-[1.25rem] font-semibold text-text"
                      >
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
                      Save your subjects on Wi-Fi to study without internet.
                    </p>
                  </div>

                  {(hasActivePass || offlineSnapshot?.hasPack === true) && isOnline && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={offlineBusy}
                        onClick={() => void handleDownloadOfflinePack()}
                        className="ep-btn-secondary text-[0.875rem]"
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
                              ? 'Update Offline Exams'
                              : 'Save for Offline'}
                        </span>
                      </button>

                      {offlineSnapshot?.hasPack === true && (
                        <button
                          type="button"
                          disabled={offlineBusy}
                          onClick={() => void handleRefreshOfflineLease()}
                          className="ep-btn-nav"
                        >
                          <RefreshCw
                            className="h-4 w-4 shrink-0 text-primary"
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
                    <CheckCircle2
                      className="h-5 w-5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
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

                {!hasActivePass &&
                  offlineSnapshot?.hasPack !== true &&
                  (isPlayTwa ? (
                    <p className="mt-4 rounded-md border border-border bg-surface-alt p-4 text-[0.875rem] text-muted">
                      Paid access is needed to save exams for offline study.
                    </p>
                  ) : (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-alt p-4">
                      <p className="text-[0.875rem] text-text">
                        Download your department once on Wi-Fi and study anywhere with zero mobile
                        data.
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowcaseOpen(true)}
                        className="ep-btn-secondary shrink-0 px-3.5 text-[0.875rem]"
                      >
                        <Sparkles
                          className="h-4 w-4 shrink-0 text-primary"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Unlock Offline Study</span>
                      </button>
                    </div>
                  ))}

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
                        className="ep-btn-primary px-4 text-[0.875rem]"
                      >
                        <RefreshCw
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{offlineBusy ? 'Checking...' : 'Check Connection & Re-sync'}</span>
                      </button>
                    )}
                  </div>
                )}

                {offlineSnapshot?.unlocked !== null && offlineSnapshot?.unlocked !== undefined && (
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem]">
                      <span className="font-semibold text-success">
                        Ready offline ({offlineSnapshot.unlocked.questionCount} questions)
                      </span>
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
                            className="ep-btn-secondary text-[0.875rem]"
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
                                {mock.durationMinutes} min · {mock.questionCount} questions ·
                                Offline
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={startingAttempt}
                                onClick={() => void handleStartOfflineAttempt('TIMED', mock.id)}
                                className="ep-btn-primary px-4 text-[0.875rem]"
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
                                className="ep-btn-secondary text-[0.875rem]"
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
                              className="ep-btn-secondary px-3 text-[0.875rem]"
                            >
                              <RefreshCw
                                className="h-4 w-4 shrink-0"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              <span>{offlineBusy ? 'Uploading...' : 'Upload Offline Results'}</span>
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
                                  {att.scorePercent ?? 0}%) · {att.passed ? 'Passed' : 'Failed'} ·
                                  Taken offline ·{' '}
                                  {att.syncStatus === 'SYNCED'
                                    ? 'Uploaded'
                                    : 'Waiting for internet'}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewAttemptId(att.attemptId);
                                  navigate('review');
                                }}
                                className="ep-btn-secondary px-3 text-[0.875rem]"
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
                aria-labelledby="home-readiness-heading"
                className="rounded-xl border border-border bg-surface p-5 sm:p-6"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        id="home-readiness-heading"
                        className="text-[1.25rem] font-semibold text-text"
                      >
                        Study Progress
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
                          ? 'Checking your progress...'
                          : 'See your scores by topic and choose what to practice next.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => navigate('readiness')}
                    className="ep-btn-secondary w-full shrink-0 text-[0.875rem] sm:w-auto"
                  >
                    <TrendingUp
                      className="h-5 w-5 shrink-0 text-primary"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>View Study Progress</span>
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
      <SeasonPassShowcaseModal
        isOpen={!isPlayTwa && !hasActivePass && showcaseOpen}
        isAuthenticated={session !== null}
        apiClient={apiClient}
        disciplineId={session?.user.disciplineId ?? null}
        publishedExamSetCount={publishedExamSetCount}
        onSubscribeNow={() => {
          setShowcaseOpen(false);
          if (session === null) {
            checkoutAfterAuthRef.current = true;
            setLoginPreferredMode('signup');
            navigate('login');
          } else {
            navigate('checkout');
          }
        }}
        onClose={() => setShowcaseOpen(false)}
      />
    </AppShell>
  );
}
