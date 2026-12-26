import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Lock, RefreshCw, Search, X } from 'lucide-react';
import { isAdminRole } from '../lib/admin-helpers.ts';
import {
  ClientRequestError,
  type DisciplineItem,
  type ExitPassApiClient,
  type LearnerUser,
} from '../lib/api-client.ts';
import { searchAndRankDisciplines } from '../lib/discipline-search.ts';
import { useIsDesktopLayout } from '../lib/viewport.ts';

export interface OnboardingPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly user: LearnerUser;
  readonly isFirstSetup: boolean;
  readonly onSaveProfile: (payload: { readonly disciplineId: string }) => Promise<void>;
  readonly onCancel?: (() => void) | undefined;
}

/** Searchable department selection screen (`disciplineId`). */
export function OnboardingPage(props: OnboardingPageProps): React.JSX.Element {
  const [disciplines, setDisciplines] = useState<readonly DisciplineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [disciplineId, setDisciplineId] = useState(props.user.disciplineId ?? '');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const loadCatalog = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const loadedDisciplines = await props.apiClient.listDisciplines(true);
      setDisciplines(loadedDisciplines);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setLoadError(err.userMessage);
      } else {
        setLoadError('Connection is slow. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [props.apiClient]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const isOperator = isAdminRole(props.user.role);
  const isSwitchLocked =
    !props.isFirstSetup && !isOperator && (props.user.disciplineSwitchesUsed ?? 0) >= 1;

  const rankedDisciplines = useMemo(() => {
    const ranked = searchAndRankDisciplines(disciplines, searchQuery);
    // Keep disciplines with published exams first; push "Coming Soon" ones to the bottom.
    const decorated = ranked.map((item, index) => ({ item, index }));
    decorated.sort((a, b) => {
      const aComing = a.item.publishedExamCount === 0 ? 1 : 0;
      const bComing = b.item.publishedExamCount === 0 ? 1 : 0;
      if (aComing !== bComing) return aComing - bComing;
      return a.index - b.index;
    });
    return decorated.map((entry) => entry.item);
  }, [disciplines, searchQuery]);

  const selectedDiscipline = disciplines.find((d) => d.id === disciplineId);
  const isDesktop = useIsDesktopLayout();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSaveError(null);

    if (disciplineId.trim().length === 0) {
      setSaveError('Please select your department to continue.');
      return;
    }

    setSaving(true);
    try {
      await props.onSaveProfile({ disciplineId });
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setSaveError(err.userMessage);
      } else {
        setSaveError('Connection is slow. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className={`mx-auto w-full space-y-6 ${isDesktop ? 'max-w-2xl' : 'max-w-full sm:max-w-[480px]'}`}
    >
      {!props.isFirstSetup && (
        <section aria-labelledby="profile-summary-heading" className="ep-card space-y-3">
          <h2 id="profile-summary-heading" className="text-[1.125rem] font-semibold text-text">
            Your Account
          </h2>
          <dl className="grid gap-3 sm:grid-cols-2 text-[0.9375rem]">
            <div>
              <dt className="text-[0.875rem] text-muted">Email Address</dt>
              <dd className="font-semibold text-text">{props.user.email ?? 'Not linked yet'}</dd>
            </div>
            <div>
              <dt className="text-[0.875rem] text-muted">Contact Phone (optional)</dt>
              <dd className="font-semibold text-text">
                {props.user.phone || 'Not provided'}
              </dd>
            </div>
          </dl>
        </section>
      )}

      <section className="ep-card">
        <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">
          {props.isFirstSetup ? 'Choose your exit-exam department' : 'Change department'}
        </h1>
        <p className="mt-1.5 text-[1rem] leading-[1.5] text-muted">
          Choose the department on your exit-exam registration. We will show exams for that
          department.
        </p>

        {!props.isFirstSetup && (
          <div
            role="status"
            className={`mt-4 flex items-start gap-2.5 rounded-md border p-3 text-[0.875rem] leading-[1.45] ${
              isSwitchLocked
                ? 'border-warning bg-[var(--ep-color-warning-bg)] text-warning'
                : 'border-border bg-surface-alt text-muted'
            }`}
          >
            {isSwitchLocked && <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            <span>
              {isOperator
                ? 'Admin account: you can preview any department anytime.'
                : isSwitchLocked
                  ? 'Your department is locked because you already used your 1 department change. Message @Exit_pass on Telegram if you transferred departments.'
                  : 'You can fix a wrong department choice for free in the first 24 hours before you start an exam. After that, you can change once.'}
            </span>
          </div>
        )}

        {loading && (
          <div className="mt-6 space-y-4" aria-label="Loading options">
            <div className="h-12 rounded-md bg-surface-alt" />
            <div className="h-12 rounded-md bg-surface-alt" />
            <div className="h-12 rounded-md bg-surface-alt" />
          </div>
        )}

        {!loading && loadError !== null && (
          <div
            role="alert"
            className="mt-6 space-y-3 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.875rem] text-danger"
          >
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              className="ep-btn-secondary text-[0.875rem]"
            >
              <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!loading && loadError === null && (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4" noValidate>
            {saveError !== null && (
              <div
                role="alert"
                className="rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] text-danger"
              >
                {saveError}
              </div>
            )}

            <div>
              <label
                htmlFor="discipline-search"
                className="block text-[0.875rem] font-semibold text-text"
              >
                Search Department ({disciplines.length} available)
              </label>
              <div className="relative mt-1.5">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  id="discipline-search"
                  name="disciplineSearch"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  disabled={saving}
                  placeholder="Type department name (e.g. Accounting, Law, Nursing, Civil)"
                  className="ep-input pl-10 pr-12"
                />
                {searchQuery.trim().length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="mt-1 text-[0.8125rem] text-muted">
                Showing {rankedDisciplines.length} of {disciplines.length} departments
                {searchQuery.trim().length > 0 ? ' (sorted by best match)' : ''}.
              </p>
            </div>

            {disciplines.length === 0 ? (
              <p className="rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] text-muted">
                No active departments are available right now. Please check back soon.
              </p>
            ) : rankedDisciplines.length === 0 ? (
              <div className="rounded-md border border-border bg-surface-alt p-4 text-[0.875rem] text-muted">
                <p>No department matched &ldquo;{searchQuery.trim()}&rdquo;.</p>
                <p className="mt-1">
                  Try a shorter keyword like Engineering, Health, Law, or Management.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="ep-btn-secondary mt-3 text-[0.875rem]"
                >
                  Show all {disciplines.length} departments
                </button>
              </div>
            ) : (
              <div
                role="radiogroup"
                aria-label="Departments"
                className="max-h-72 space-y-2 overflow-y-auto rounded-md border border-border bg-surface-alt p-2"
              >
                {rankedDisciplines.map((item) => {
                  const isSelected = item.id === disciplineId;
                  const isComingSoon = item.publishedExamCount === 0;
                  const isDisabled = saving || isSwitchLocked || isComingSoon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      disabled={isDisabled}
                      onClick={() => {
                        setDisciplineId(item.id);
                        setSaveError(null);
                      }}
                      className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-primary bg-primary text-on-primary shadow-sm'
                          : 'border-border bg-surface text-text hover:bg-surface-alt'
                      } ${isComingSoon ? 'opacity-60' : ''}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-[0.9375rem] font-semibold leading-[1.35]">
                          {item.name}
                        </span>
                        <span className="block text-[0.75rem] text-muted">
                          {isComingSoon
                            ? 'Coming Soon'
                            : `${item.publishedExamCount} Exams • ${item.publishedQuestionCount.toLocaleString()} Questions`}
                        </span>
                      </span>
                      {isSelected && <Check className="h-5 w-5 shrink-0" strokeWidth={2.25} />}
                    </button>
                  );
                })}
              </div>
            )}

            <p className="mt-2 text-[0.75rem] leading-[1.4] text-muted">
              Don't see your department yet? Request it on Telegram (@Exit_pass) and we'll prioritize
              adding it.
            </p>

            {selectedDiscipline !== undefined && (
              <div className="rounded-md border border-primary bg-surface-alt p-3 text-[0.875rem] text-text">
                <p className="font-semibold">Selected: {selectedDiscipline.name}</p>
                <p className="mt-0.5 text-muted">
                  Exam format: {selectedDiscipline.examQuestionCount ?? 100} questions ·{' '}
                  {selectedDiscipline.examDurationMinutes ?? 120} minutes
                </p>
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                type="submit"
                disabled={saving || disciplines.length === 0 || isSwitchLocked}
                className="ep-btn-primary flex-1 text-[1rem]"
              >
                {saving ? 'Saving...' : props.isFirstSetup ? 'Continue' : 'Save'}
              </button>

              {props.onCancel !== undefined && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={props.onCancel}
                  className="ep-btn-secondary px-5 text-[1rem]"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
