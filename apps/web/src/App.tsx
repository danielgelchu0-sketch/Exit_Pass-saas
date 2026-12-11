import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookCheck,
  Clock,
  HelpCircle,
  MessageCircle,
  Play,
  RefreshCw,
  Settings,
  WifiOff,
} from 'lucide-react';
import { AppShell, type AppRoute } from './components/AppShell.tsx';
import {
  SeasonPassUpgradeCard,
  type UpgradePromptReason,
} from './components/SeasonPassUpgradeCard.tsx';
import {
  ClientRequestError,
  createApiClient,
  getOrCreateDeviceFingerprint,
  loadStoredSession,
  saveStoredSession,
  type AuthSession,
  type DisciplineItem,
  type ExamAttemptMode,
  type InstitutionItem,
  type MockExamItem,
  type StartAttemptResponse,
} from './lib/api-client.ts';
import { getTelegramHandle, getTelegramSupportUrl } from './lib/support.ts';
import { HelpPage } from './pages/HelpPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { OnboardingPage } from './pages/OnboardingPage.tsx';

function routeFromPathname(pathname: string): AppRoute {
  if (pathname === '/help') return 'help';
  if (pathname === '/onboarding') return 'onboarding';
  if (pathname === '/login') return 'login';
  return 'home';
}

function pathnameForRoute(route: AppRoute): string {
  if (route === 'home') return '/';
  return `/${route}`;
}

export function App(): React.JSX.Element {
  const apiClient = useMemo(() => createApiClient(), []);
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [requestedRoute, setRequestedRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? routeFromPathname(window.location.pathname) : 'home',
  );
  const [selectedDiscipline, setSelectedDiscipline] = useState<DisciplineItem | null>(null);
  const [selectedInstitution, setSelectedInstitution] = useState<InstitutionItem | null>(null);

  const [mocks, setMocks] = useState<readonly MockExamItem[]>([]);
  const [freeMocksRemaining, setFreeMocksRemaining] = useState<number>(2);
  const [hasActivePass, setHasActivePass] = useState<boolean>(false);
  const [mocksLoading, setMocksLoading] = useState<boolean>(false);
  const [mocksError, setMocksError] = useState<string | null>(null);
  const [startingAttempt, setStartingAttempt] = useState<boolean>(false);
  const [attemptError, setAttemptError] = useState<string | null>(null);
  const [upgradePrompt, setUpgradePrompt] = useState<{
    readonly reason: UpgradePromptReason;
    readonly message?: string | undefined;
  } | null>(null);
  const [startedAttempt, setStartedAttempt] = useState<StartAttemptResponse | null>(null);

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
        : needsOnboarding || requestedRoute === 'onboarding'
          ? 'onboarding'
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
      return;
    }

    setMocksLoading(true);
    setMocksError(null);
    try {
      const response = await withTokenRefresh((token) =>
        apiClient.listMocks(token, session.user.disciplineId ?? undefined),
      );
      setMocks(response.mocks);
      setFreeMocksRemaining(response.freeMocksRemaining);
      setHasActivePass(response.hasActivePass);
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

  useEffect(() => {
    if (
      session === null ||
      session.user.disciplineId === null ||
      session.user.institutionId === null
    ) {
      setSelectedDiscipline(null);
      setSelectedInstitution(null);
      setMocks([]);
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

    return () => {
      cancelled = true;
    };
  }, [apiClient, loadMocks, session]);

  const handleSignedIn = useCallback(
    (nextSession: AuthSession): void => {
      saveStoredSession(nextSession);
      setSession(nextSession);
      setStartedAttempt(null);
      setUpgradePrompt(null);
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
    saveStoredSession(null);
    setSession(null);
    setStartedAttempt(null);
    setUpgradePrompt(null);
    navigate('login');
    if (current !== null) {
      void apiClient.logout(current.accessToken, current.refreshToken).catch(() => {
        // Local session already cleared.
      });
    }
  }, [apiClient, navigate, session]);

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
      setSession((prev) => {
        if (prev === null) return null;
        const nextSession: AuthSession = { ...prev, user: updatedUser };
        saveStoredSession(nextSession);
        return nextSession;
      });
      setStartedAttempt(null);
      setUpgradePrompt(null);
      navigate('home');
    },
    [apiClient, navigate, withTokenRefresh],
  );

  const handleStartAttempt = useCallback(
    async (mode: ExamAttemptMode, mockExamId?: string): Promise<void> => {
      setStartingAttempt(true);
      setAttemptError(null);
      setUpgradePrompt(null);

      try {
        const result = await withTokenRefresh((token) =>
          apiClient.startAttempt(token, {
            mode,
            ...(mockExamId !== undefined ? { mockExamId } : {}),
          }),
        );
        setStartedAttempt(result);
        await loadMocks();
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
    [apiClient, loadMocks, withTokenRefresh],
  );

  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  return (
    <AppShell
      route={activeRoute}
      isAuthenticated={session !== null}
      isTimedExamActive={false}
      onNavigate={navigate}
      onSignOut={session !== null ? handleSignOut : undefined}
    >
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
          onSaveProfile={handleSaveProfile}
          onCancel={!needsOnboarding ? () => navigate('home') : undefined}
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
                  Season Pass Active — all exams and Practice Mode are unlocked.
                </span>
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
              <span className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface-alt px-3 text-[0.875rem] font-medium text-text">
                <WifiOff
                  className="h-5 w-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Data-Saver: {session.user.dataSaverPref ? 'On' : 'Off'}</span>
              </span>

              <button
                type="button"
                onClick={() => navigate('onboarding')}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Settings className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Edit Profile</span>
              </button>
            </div>
          </section>

          {upgradePrompt !== null && (
            <SeasonPassUpgradeCard
              reason={upgradePrompt.reason}
              customMessage={upgradePrompt.message}
              onDismiss={() => setUpgradePrompt(null)}
            />
          )}

          {upgradePrompt === null && !hasActivePass && freeMocksRemaining === 0 && (
            <SeasonPassUpgradeCard reason="free_limit" />
          )}

          {startedAttempt !== null && (
            <section
              role="status"
              className="rounded-lg border border-success bg-[var(--ep-color-success-bg)] p-5"
            >
              <h2 className="text-[1.125rem] font-semibold text-success">
                {startedAttempt.mode === 'TIMED' ? 'Exam Mode Started' : 'Practice Mode Started'}
              </h2>
              <p className="mt-1 text-[0.875rem] text-text">
                {startedAttempt.mode === 'TIMED'
                  ? 'Your timed session is active. Answers remain hidden until you submit or time runs out (50% pass mark).'
                  : 'Your untimed practice session is active with instant Correct / Wrong feedback.'}
              </p>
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
                          onClick={() => void handleStartAttempt('TIMED', mock.id)}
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
                          onClick={() => void handleStartAttempt('TUTOR', mock.id)}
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
