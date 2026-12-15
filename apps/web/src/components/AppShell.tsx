import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BookOpen,
  Download,
  HelpCircle,
  Home,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import type { ThemeMode } from '../lib/theme.ts';
import { INDEPENDENT_EXAM_PREP_NOTICE } from '../lib/twa.ts';

export type AppRoute =
  | 'home'
  | 'login'
  | 'onboarding'
  | 'help'
  | 'delete-account'
  | 'readiness'
  | 'exam'
  | 'review'
  | 'checkout'
  | 'checkout-status'
  | 'admin';

export interface AppShellProps {
  readonly route: AppRoute;
  readonly isAuthenticated: boolean;
  readonly isAdmin?: boolean | undefined;
  readonly isTimedExamActive?: boolean | undefined;
  readonly isOffline?: boolean | undefined;
  readonly dataSaverActive?: boolean | undefined;
  readonly hideChrome?: boolean | undefined;
  readonly canInstallApp?: boolean | undefined;
  readonly onInstallApp?: (() => void) | undefined;
  readonly theme?: ThemeMode | undefined;
  readonly onToggleTheme?: (() => void) | undefined;
  readonly onNavigate: (route: AppRoute) => void;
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
      className="min-h-screen flex flex-col bg-bg text-text"
      data-exam-mode={timedExamActive ? 'timed' : undefined}
      data-data-saver={props.dataSaverActive === true ? 'true' : undefined}
    >
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex min-h-[56px] w-full max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => props.onNavigate(props.isAuthenticated ? 'home' : 'login')}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-md px-1 text-left text-[1.125rem] font-bold tracking-tight text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <BookOpen className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Exit_Pass</span>
            </button>
            {props.isOffline === true && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-[var(--ep-color-info-bg)] px-2.5 py-1 text-[0.75rem] font-semibold text-text"
              >
                <WifiOff
                  className="h-3.5 w-3.5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Studying Offline</span>
              </span>
            )}
          </div>

          {!timedExamActive && (
            <div ref={menuContainerRef} className="relative flex items-center gap-2">
              {props.canInstallApp === true && props.onInstallApp !== undefined && (
                <button
                  type="button"
                  onClick={props.onInstallApp}
                  className="ep-btn-secondary px-3 text-[0.875rem]"
                >
                  <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Install App</span>
                </button>
              )}

              {props.onToggleTheme !== undefined && (
                <button
                  type="button"
                  onClick={props.onToggleTheme}
                  aria-label={
                    props.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
                  }
                  className="ep-btn-nav"
                >
                  {props.theme === 'dark' ? (
                    <>
                      <Sun
                        className="h-4 w-4 shrink-0 text-accent"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Light</span>
                    </>
                  ) : (
                    <>
                      <Moon
                        className="h-4 w-4 shrink-0 text-primary"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Dark</span>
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
                    className={menuOpen ? 'ep-btn-primary px-3.5' : 'ep-btn-nav px-3.5'}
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
                        <span>Pass Readiness</span>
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

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">{props.children}</main>

      {!timedExamActive && (
        <footer className="border-t border-border bg-surface">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-4 text-[0.875rem] text-muted">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => props.onNavigate('help')}
                  className="ep-btn-nav"
                >
                  How to Use &amp; FAQ
                </button>
                <a
                  href={telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ep-btn-secondary text-[0.875rem]"
                >
                  Telegram Support (@{telegramHandle})
                </a>
              </div>
              <p className="text-[0.875rem] text-muted">
                Exit_Pass — National Exit Exam Preparation
              </p>
            </div>
            <p className="text-[0.75rem] leading-[1.45] text-muted">
              {INDEPENDENT_EXAM_PREP_NOTICE}
            </p>
          </div>
        </footer>
      )}
    </div>
  );
}
