import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Download,
  HelpCircle,
  Home,
  Info,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import type { ThemeMode } from '../lib/theme.ts';
import { INDEPENDENT_EXAM_PREP_NOTICE } from '../lib/twa.ts';
import { useIsDesktopLayout } from '../lib/viewport.ts';

export type AppRoute =
  | 'home'
  | 'login'
  | 'onboarding'
  | 'about'
  | 'help'
  | 'terms'
  | 'privacy'
  | 'delete-account'
  | 'readiness'
  | 'exam'
  | 'review'
  | 'checkout'
  | 'checkout-status'
  | 'admin';

export interface AppShellProps {
  readonly route: AppRoute;
  readonly canGoBack?: boolean | undefined;
  readonly isAuthenticated: boolean;
  readonly isAdmin?: boolean | undefined;
  readonly isTimedExamActive?: boolean | undefined;
  readonly isOffline?: boolean | undefined;
  readonly dataSaverActive?: boolean | undefined;
  readonly hideChrome?: boolean | undefined;
  readonly canInstallApp?: boolean | undefined;
  readonly onInstallApp?: (() => void) | undefined;
  readonly showUnlockPassCta?: boolean | undefined;
  readonly onOpenShowcase?: (() => void) | undefined;
  readonly theme?: ThemeMode | undefined;
  readonly onToggleTheme?: (() => void) | undefined;
  readonly onNavigate: (route: AppRoute) => void;
  readonly onBack?: (() => void) | undefined;
  readonly onSignOut?: (() => void) | undefined;
  readonly children: ReactNode;
}

/**
 * Shared mobile-first (360px) app shell.
 * Hides `/help` and Telegram support links during active `TIMED` exams per `docs/02_DESIGN_SYSTEM.md`.
 */
export function AppShell(props: AppShellProps): React.JSX.Element {
  const timedExamActive = props.isTimedExamActive === true;
  const hideChrome = props.hideChrome === true;
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();
  const isDesktop = useIsDesktopLayout();
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [props.route, props.isAuthenticated, timedExamActive]);

  useEffect(() => {
    if (!menuOpen || typeof document === 'undefined') return undefined;

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target;
      if (
        target instanceof Node &&
        menuContainerRef.current !== null &&
        !menuContainerRef.current.contains(target)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleMenuNavigate = (route: AppRoute): void => {
    setMenuOpen(false);
    props.onNavigate(route);
  };

  if (hideChrome) {
    return (
      <div
        className="min-h-screen bg-bg text-text"
        data-exam-mode={timedExamActive ? 'timed' : undefined}
        data-data-saver={props.dataSaverActive === true ? 'true' : undefined}
      >
        {props.children}
      </div>
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col overflow-x-hidden bg-bg text-text"
      data-exam-mode={timedExamActive ? 'timed' : undefined}
      data-data-saver={props.dataSaverActive === true ? 'true' : undefined}
    >
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex min-h-[56px] w-full max-w-5xl items-center justify-between gap-2 px-3 py-1 sm:px-4">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            {props.onBack !== undefined &&
              (props.canGoBack === true ||
                (props.route !== 'home' &&
                  props.route !== 'login' &&
                  props.route !== 'onboarding')) && (
                <button
                  type="button"
                  onClick={props.onBack}
                  aria-label="Go back"
                  title="Go back"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-md px-1 text-[0.875rem] font-semibold text-text transition-colors hover:bg-surface-alt hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:px-2"
                >
                  <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">Back</span>
                </button>
              )}
            <button
              type="button"
              onClick={() => props.onNavigate(props.isAuthenticated ? 'home' : 'login')}
              aria-label="Exit_Pass home"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-0.5 text-left text-[1.0625rem] font-bold tracking-tight text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:gap-2"
            >
              <BookOpen className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="max-[380px]:hidden">Exit_Pass</span>
            </button>
            {props.isOffline === true && (
              <span
                role="status"
                className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border bg-[var(--ep-color-info-bg)] px-2 py-0.5 text-[0.75rem] font-semibold text-text whitespace-nowrap"
              >
                <WifiOff
                  className="h-3.5 w-3.5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Studying Offline</span>
                <span className="sm:hidden">Offline</span>
              </span>
            )}
          </div>

          {!timedExamActive && (
            <div
              ref={menuContainerRef}
              className="relative flex shrink-0 items-center gap-1 sm:gap-2"
            >
              {!props.isAuthenticated && (
                <button
                  type="button"
                  onClick={() => props.onNavigate('help')}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 py-1 text-[0.8125rem] font-medium text-text whitespace-nowrap transition-colors hover:bg-surface-alt hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <HelpCircle
                    className="h-4 w-4 shrink-0 text-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">How to Use</span>
                  <span className="max-[380px]:hidden sm:hidden">Help</span>
                </button>
              )}

              {props.showUnlockPassCta === true && props.onOpenShowcase !== undefined && (
                <button
                  type="button"
                  aria-label="View Full Access plans"
                  onClick={props.onOpenShowcase}
                  className="ep-btn-primary min-h-[44px] shrink-0 gap-1 px-2.5 text-[0.8125rem] sm:px-3"
                >
                  <Sparkles
                    className="hidden h-4 w-4 shrink-0 sm:block"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="max-[380px]:hidden">Get All Exams</span>
                  <span className="hidden max-[380px]:inline">Access</span>
                </button>
              )}

              {props.canInstallApp === true && props.onInstallApp !== undefined && (
                <button
                  type="button"
                  onClick={props.onInstallApp}
                  aria-label="Install app"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[0.8125rem] font-semibold text-text whitespace-nowrap transition-colors hover:border-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">Install App</span>
                </button>
              )}

              {props.onToggleTheme !== undefined && (
                <button
                  type="button"
                  onClick={props.onToggleTheme}
                  aria-label={
                    props.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
                  }
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[0.8125rem] font-semibold text-text whitespace-nowrap transition-colors hover:border-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {props.theme === 'dark' ? (
                    <>
                      <Sun
                        className="h-4 w-4 shrink-0 text-accent"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="hidden sm:inline">Light</span>
                    </>
                  ) : (
                    <>
                      <Moon
                        className="h-4 w-4 shrink-0 text-primary"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="hidden sm:inline">Dark</span>
                    </>
                  )}
                </button>
              )}

              {props.isAuthenticated && (
                <>
                  <button
                    type="button"
                    aria-expanded={menuOpen}
                    aria-haspopup="menu"
                    aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                    onClick={() => setMenuOpen((prev) => !prev)}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border px-2.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                      menuOpen
                        ? 'border-primary bg-primary text-on-primary'
                        : 'border-border bg-surface text-text hover:border-primary hover:bg-surface-alt'
                    }`}
                  >
                    {menuOpen ? (
                      <X className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden="true" />
                    ) : (
                      <Menu className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden="true" />
                    )}
                  </button>

                  {menuOpen && (
                    <nav
                      role="menu"
                      aria-label="Main navigation"
                      className="absolute right-0 top-full z-30 mt-2 w-56 space-y-1.5 rounded-xl border border-border bg-surface p-2 shadow-lg"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleMenuNavigate('home')}
                        aria-current={props.route === 'home' ? 'page' : undefined}
                        className={
                          props.route === 'home'
                            ? 'ep-btn-primary w-full justify-start px-3.5 text-[0.875rem]'
                            : 'ep-btn-nav w-full justify-start'
                        }
                      >
                        <Home className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>Home</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleMenuNavigate('readiness')}
                        aria-current={props.route === 'readiness' ? 'page' : undefined}
                        className={
                          props.route === 'readiness'
                            ? 'ep-btn-primary w-full justify-start px-3.5 text-[0.875rem]'
                            : 'ep-btn-nav w-full justify-start'
                        }
                      >
                        <TrendingUp
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Study Progress</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleMenuNavigate('help')}
                        aria-current={props.route === 'help' ? 'page' : undefined}
                        className={
                          props.route === 'help'
                            ? 'ep-btn-primary w-full justify-start px-3.5 text-[0.875rem]'
                            : 'ep-btn-nav w-full justify-start'
                        }
                      >
                        <HelpCircle
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>How to Use &amp; FAQ</span>
                      </button>

                      {props.showUnlockPassCta === true && props.onOpenShowcase !== undefined && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            props.onOpenShowcase?.();
                          }}
                          className="ep-btn-primary w-full justify-start px-3.5 text-[0.875rem]"
                        >
                          <Sparkles
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Unlock Full Access</span>
                        </button>
                      )}

                      {props.isAdmin === true && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => handleMenuNavigate('admin')}
                          aria-current={props.route === 'admin' ? 'page' : undefined}
                          className={
                            props.route === 'admin'
                              ? 'ep-btn-primary w-full justify-start px-3.5 text-[0.875rem]'
                              : 'ep-btn-nav w-full justify-start'
                          }
                        >
                          <ShieldCheck
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Admin</span>
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleMenuNavigate('about')}
                        aria-current={props.route === 'about' ? 'page' : undefined}
                        className={
                          props.route === 'about'
                            ? 'ep-btn-primary w-full justify-start px-3.5 text-[0.9375rem]'
                            : 'ep-btn-nav w-full justify-start text-[0.9375rem]'
                        }
                      >
                        <Info className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>About Exit_Pass</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleMenuNavigate('delete-account')}
                        aria-current={props.route === 'delete-account' ? 'page' : undefined}
                        className={
                          props.route === 'delete-account'
                            ? 'ep-btn-primary w-full justify-start px-3.5 text-[0.875rem]'
                            : 'ep-btn-nav w-full justify-start text-danger hover:border-danger'
                        }
                      >
                        <Trash2
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Delete Account</span>
                      </button>

                      {props.onSignOut !== undefined && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            props.onSignOut?.();
                          }}
                          className="ep-btn-nav w-full justify-start text-danger hover:border-danger"
                        >
                          <LogOut
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span>Sign Out</span>
                        </button>
                      )}
                    </nav>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 sm:py-8">{props.children}</main>

      {!timedExamActive && (
        <footer className="border-t border-border bg-surface">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-2.5 px-4 py-4 text-[0.875rem] text-muted sm:py-5">
            <div
              className={
                isDesktop
                  ? 'flex flex-row items-center justify-between gap-3'
                  : 'flex flex-col gap-2'
              }
            >
              <nav
                aria-label="Footer links"
                className="flex flex-wrap items-center gap-x-4 gap-y-1"
              >
                <button
                  type="button"
                  onClick={() => props.onNavigate('help')}
                  className="ep-link min-h-[36px] text-[0.875rem]"
                >
                  How to Use &amp; FAQ
                </button>
                <a
                  href={telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ep-link min-h-[36px] text-[0.875rem]"
                >
                  Telegram Support (@{telegramHandle})
                </a>
                <button
                  type="button"
                  onClick={() => props.onNavigate('about')}
                  className="ep-link min-h-[36px] text-[0.875rem]"
                >
                  About
                </button>
                <button
                  type="button"
                  onClick={() => props.onNavigate('terms')}
                  className="ep-link min-h-[36px] text-[0.875rem]"
                >
                  Terms
                </button>
                <button
                  type="button"
                  onClick={() => props.onNavigate('privacy')}
                  className="ep-link min-h-[36px] text-[0.875rem]"
                >
                  Privacy
                </button>
              </nav>
              <p className="text-[0.875rem] font-medium text-text">
                Powered by <span className="font-bold text-primary">Biruhdigital</span> · Version
                1.0
              </p>
            </div>
            <p className="text-[0.8125rem] leading-[1.5] text-muted">
              {INDEPENDENT_EXAM_PREP_NOTICE}
            </p>
          </div>
        </footer>
      )}
    </div>
  );
}
