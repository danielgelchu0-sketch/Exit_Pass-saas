import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import {
  ClientRequestError,
  type DisciplineItem,
  type ExitPassApiClient,
  type InstitutionItem,
  type InstitutionType,
  type LearnerUser,
} from '../lib/api-client.ts';
import { detectDefaultDataSaver } from '../lib/support.ts';

export interface OnboardingPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly user: LearnerUser;
  readonly isFirstSetup: boolean;
  readonly effectiveDataSaverPref?: boolean | undefined;
  readonly onSaveProfile: (payload: {
    readonly displayName: string | null;
    readonly disciplineId: string;
    readonly institutionId: string;
    readonly dataSaverPref: boolean;
  }) => Promise<void>;
  readonly onCancel?: (() => void) | undefined;
}

/** Learner onboarding and profile selection screen (department, university, Data-Saver). */
export function OnboardingPage(props: OnboardingPageProps): React.JSX.Element {
  const [disciplines, setDisciplines] = useState<readonly DisciplineItem[]>([]);
  const [institutions, setInstitutions] = useState<readonly InstitutionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(props.user.displayName ?? '');
  const [disciplineId, setDisciplineId] = useState(props.user.disciplineId ?? '');
  const [institutionFilter, setInstitutionFilter] = useState<'ALL' | InstitutionType>('ALL');
  const [institutionId, setInstitutionId] = useState(props.user.institutionId ?? '');
  const [dataSaverPref, setDataSaverPref] = useState(
    props.effectiveDataSaverPref ??
      (props.user.disciplineId === null && !props.user.dataSaverPref
        ? detectDefaultDataSaver()
        : props.user.dataSaverPref),
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const loadCatalog = useCallback(async (): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const [loadedDisciplines, loadedInstitutions] = await Promise.all([
        props.apiClient.listDisciplines(true),
        props.apiClient.listInstitutions(),
      ]);
      setDisciplines(loadedDisciplines);
      setInstitutions(loadedInstitutions);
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

  const filteredInstitutions =
    institutionFilter === 'ALL'
      ? institutions
      : institutions.filter((item) => item.type === institutionFilter);

  const selectedDiscipline = disciplines.find((d) => d.id === disciplineId);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSaveError(null);

    if (disciplineId.trim().length === 0) {
      setSaveError('Please select your department to continue.');
      return;
    }
    if (institutionId.trim().length === 0) {
      setSaveError('Please select your university or college to continue.');
      return;
    }

    const trimmedName = displayName.trim();
    setSaving(true);
    try {
      await props.onSaveProfile({
        displayName: trimmedName.length > 0 ? trimmedName : null,
        disciplineId,
        institutionId,
        dataSaverPref,
      });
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
    <div className="mx-auto max-w-xl space-y-6">
      <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
        <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">
          {props.isFirstSetup ? 'Set up your study profile' : 'Your study profile'}
        </h1>
        <p className="mt-1.5 text-[1rem] leading-[1.5] text-muted">
          Choose your department and university so your mock exams match your exit exam track.
        </p>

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
              className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-danger bg-surface px-4 font-semibold text-danger hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!loading && loadError === null && (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-5" noValidate>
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
                htmlFor="display-name-input"
                className="block text-[0.875rem] font-semibold text-text"
              >
                Your Name (optional)
              </label>
              <input
                id="display-name-input"
                type="text"
                maxLength={120}
                placeholder="e.g. Abebe Kebede"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                disabled={saving}
                className="mt-1.5 min-h-[48px] w-full rounded-md border border-border bg-surface px-3 text-[1rem] text-text placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div>
              <label
                htmlFor="discipline-select"
                className="block text-[0.875rem] font-semibold text-text"
              >
                Department / Field of Study
              </label>
              {disciplines.length === 0 ? (
                <p className="mt-1.5 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] text-muted">
                  No active departments are available right now. Please check back soon.
                </p>
              ) : (
                <select
                  id="discipline-select"
                  value={disciplineId}
                  onChange={(e) => setDisciplineId(e.target.value)}
                  disabled={saving}
                  className="mt-1.5 min-h-[48px] w-full rounded-md border border-border bg-surface px-3 text-[1rem] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">Select your department</option>
                  {disciplines.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}

              {selectedDiscipline !== undefined && (
                <div className="mt-2 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] text-muted">
                  {selectedDiscipline.amharicName !== null && (
                    <p lang="am" className="font-medium text-text">
                      {selectedDiscipline.amharicName}
                    </p>
                  )}
                  <p>
                    Exam format: {selectedDiscipline.examQuestionCount ?? 100} questions ·{' '}
                    {selectedDiscipline.examDurationMinutes ?? 120} minutes
                  </p>
                </div>
              )}
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="institution-select"
                  className="block text-[0.875rem] font-semibold text-text"
                >
                  University / College
                </label>

                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label="Filter university type"
                >
                  {(['ALL', 'PUBLIC', 'PRIVATE'] as const).map((filterOption) => (
                    <button
                      key={filterOption}
                      type="button"
                      onClick={() => setInstitutionFilter(filterOption)}
                      className={`min-h-[48px] rounded-md px-3 text-[0.875rem] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                        institutionFilter === filterOption
                          ? 'bg-primary text-on-primary'
                          : 'border border-border bg-surface text-text hover:bg-surface-alt'
                      }`}
                    >
                      {filterOption === 'ALL'
                        ? 'All'
                        : filterOption === 'PUBLIC'
                          ? 'Public'
                          : 'Private'}
                    </button>
                  ))}
                </div>
              </div>

              {filteredInstitutions.length === 0 ? (
                <p className="mt-1.5 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] text-muted">
                  No universities found for this filter.
                </p>
              ) : (
                <select
                  id="institution-select"
                  value={institutionId}
                  onChange={(e) => setInstitutionId(e.target.value)}
                  disabled={saving}
                  className="mt-1.5 min-h-[48px] w-full rounded-md border border-border bg-surface px-3 text-[1rem] text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">Select your university or college</option>
                  {filteredInstitutions.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} ({inst.type === 'PUBLIC' ? 'Public' : 'Private'})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] leading-[1.5] text-text">
              <input
                type="checkbox"
                checked={dataSaverPref}
                onChange={(e) => setDataSaverPref(e.target.checked)}
                disabled={saving}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ep-color-primary)]"
              />
              <span className="flex items-start gap-2">
                <WifiOff
                  className="mt-0.5 h-5 w-5 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  <strong className="block font-semibold text-text">Data-Saver Mode</strong>
                  Skip extra images on mobile data until you tap to load them.
                </span>
              </span>
            </label>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                type="submit"
                disabled={saving || disciplines.length === 0 || institutions.length === 0}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                {saving
                  ? 'Saving profile...'
                  : props.isFirstSetup
                    ? 'Save & Continue'
                    : 'Save Changes'}
              </button>

              {props.onCancel !== undefined && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={props.onCancel}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-5 text-[1rem] font-medium text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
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
