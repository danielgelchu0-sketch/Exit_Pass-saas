import type { ReactNode } from 'react';
import {
  BookOpen,
  HelpCircle,
  LogOut,
  MessageCircle,
  Settings,
  ShieldCheck,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';

export type AppRoute =
  | 'home'
  | 'login'
  | 'onboarding'
  | 'help'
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
      <header className="sticky top-0 z-20 border-b border-border bg-surface">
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
            <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => props.onNavigate('help')}
                aria-current={props.route === 'help' ? 'page' : undefined}
                className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-md px-3 text-[0.875rem] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                  props.route === 'help'
                    ? 'bg-surface-alt text-primary'
                    : 'text-text hover:bg-surface-alt'
                }`}
              >
                <HelpCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>How to Use</span>
              </button>

              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] items-center gap-1.5 rounded-md px-3 text-[0.875rem] font-medium text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Help</span>
              </a>

              {props.isAuthenticated && (
                <>
                  <button
                    type="button"
                    onClick={() => props.onNavigate('readiness')}
                    aria-current={props.route === 'readiness' ? 'page' : undefined}
                    className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-md px-3 text-[0.875rem] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                      props.route === 'readiness'
                        ? 'bg-surface-alt text-primary'
                        : 'text-text hover:bg-surface-alt'
                    }`}
                  >
                    <TrendingUp
                      className="h-5 w-5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>Readiness</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => props.onNavigate('onboarding')}
                    aria-current={props.route === 'onboarding' ? 'page' : undefined}
                    className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-md px-3 text-[0.875rem] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                      props.route === 'onboarding'
                        ? 'bg-surface-alt text-primary'
                        : 'text-text hover:bg-surface-alt'
                    }`}
                  >
                    <Settings className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Profile</span>
                  </button>

                  {props.isAdmin === true && (
                    <button
                      type="button"
                      onClick={() => props.onNavigate('admin')}
                      aria-current={props.route === 'admin' ? 'page' : undefined}
                      className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-md px-3 text-[0.875rem] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                        props.route === 'admin'
                          ? 'bg-surface-alt text-primary'
                          : 'text-text hover:bg-surface-alt'
                      }`}
                    >
                      <ShieldCheck
                        className="h-5 w-5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>Admin</span>
                    </button>
                  )}

                  {props.onSignOut !== undefined && (
                    <button
                      type="button"
                      onClick={props.onSignOut}
                      className="inline-flex min-h-[48px] items-center gap-1.5 rounded-md px-3 text-[0.875rem] font-medium text-muted hover:bg-surface-alt hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <LogOut className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  )}
                </>
              )}
            </nav>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">{props.children}</main>

      {!timedExamActive && (
        <footer className="border-t border-border bg-surface">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 py-4 text-[0.875rem] text-muted sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => props.onNavigate('help')}
                className="inline-flex min-h-[48px] items-center font-medium text-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                How to Use &amp; FAQ
              </button>
              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] items-center font-medium text-primary underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                Telegram Support (@{telegramHandle})
              </a>
            </div>
            <p className="text-[0.875rem] text-muted">Exit_Pass — National Exit Exam Preparation</p>
          </div>
        </footer>
      )}
    </div>
  );
}
