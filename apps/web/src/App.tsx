import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookCheck, HelpCircle, MessageCircle, Settings, WifiOff } from 'lucide-react';
import { AppShell, type AppRoute } from './components/AppShell.tsx';
import {
  ClientRequestError,
  createApiClient,
  getOrCreateDeviceFingerprint,
  loadStoredSession,
  saveStoredSession,
  type AuthSession,
  type DisciplineItem,
  type InstitutionItem,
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

  useEffect(() => {
    if (
      session === null ||
      session.user.disciplineId === null ||
      session.user.institutionId === null
    ) {
      setSelectedDiscipline(null);
      setSelectedInstitution(null);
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

    return () => {
      cancelled = true;
    };
  }, [apiClient, session]);

  const handleSignedIn = useCallback(
    (nextSession: AuthSession): void => {
      saveStoredSession(nextSession);
      setSession(nextSession);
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
      if (session === null) {
        navigate('login');
        return;
      }

      try {
        const updatedUser = await apiClient.updateProfile(session.accessToken, payload);
        const nextSession: AuthSession = { ...session, user: updatedUser };
        saveStoredSession(nextSession);
        setSession(nextSession);
        navigate('home');
      } catch (err: unknown) {
        if (err instanceof ClientRequestError && err.requiresReauth) {
          try {
            const refreshed = await apiClient.refreshTokens({
              refreshToken: session.refreshToken,
              deviceFingerprint: getOrCreateDeviceFingerprint(),
            });
            const updatedUser = await apiClient.updateProfile(refreshed.accessToken, payload);
            const nextSession: AuthSession = {
              accessToken: refreshed.accessToken,
              refreshToken: refreshed.refreshToken,
              user: updatedUser,
            };
            saveStoredSession(nextSession);
            setSession(nextSession);
            navigate('home');
            return;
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

  const freeMocksRemaining = session !== null ? Math.max(0, 2 - session.user.freeMocksUsed) : 2;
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
              Your study profile is saved. You have{' '}
              <strong className="font-semibold text-text">
                {freeMocksRemaining} free timed {freeMocksRemaining === 1 ? 'exam' : 'exams'}
              </strong>{' '}
              available.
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

          <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <BookCheck
                className="mt-0.5 h-6 w-6 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div>
                <h2 className="text-[1.25rem] font-semibold leading-[1.35] text-text">
                  Ready to prepare
                </h2>
                <p className="mt-1 text-[1rem] leading-[1.5] text-muted">
                  Exam Mode follows the 50% national pass mark. Practice Mode and offline study
                  packs unlock with a Season Pass.
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => navigate('help')}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <HelpCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Read How to Use &amp; FAQ</span>
              </button>

              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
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
