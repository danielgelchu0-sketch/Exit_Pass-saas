import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Coins,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  ClientRequestError,
  type AdminBlueprintItem,
  type AdminDisciplineItem,
  type AdminExamSittingItem,
  type AdminProductWithPricesItem,
  type ExitPassApiClient,
  type ReviewStatus,
} from '../lib/api-client.ts';
import {
  addisInputValueToIsoOffset,
  formatAddisWithGeez,
  formatEtb,
  isAdminRole,
  parseEtbPriceDraft,
  sumBlueprintWeights,
  utcIsoToAddisInputValue,
  validateBlueprintDrafts,
  type BlueprintModuleDraft,
} from '../lib/admin-helpers.ts';

type AdminTab = 'disciplines' | 'blueprints' | 'sittings' | 'pricing';

export interface AdminPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly userRole: string;
  readonly withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  readonly onCatalogChanged?: (() => void) | undefined;
  readonly onBackHome: () => void;
}

function getDefaultAddisRange(): {
  readonly start: string;
  readonly end: string;
  readonly passFrom: string;
  readonly passUntil: string;
} {
  const now = new Date();
  const y = now.getUTCFullYear() + 1;
  return {
    start: `${y}-06-14T08:00`,
    end: `${y}-06-25T18:00`,
    passFrom: utcIsoToAddisInputValue(now.toISOString()),
    passUntil: `${y}-07-15T23:59`,
  };
}

/**
 * Single-operator Admin Console (`/admin`, `SUPER_ADMIN` / `OPS_ADMIN` only).
 * Manages Disciplines, 100%-weighted Blueprints, Africa/Addis_Ababa Exam Sittings,
 * Season Pass Products, and immutable ETB PriceVersions (`FR-025`, `BR-007`).
 */
export function AdminPage(props: AdminPageProps): React.JSX.Element {
  const allowed = isAdminRole(props.userRole);
  const [tab, setTab] = useState<AdminTab>('disciplines');
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [disciplines, setDisciplines] = useState<readonly AdminDisciplineItem[]>([]);
  const [blueprints, setBlueprints] = useState<readonly AdminBlueprintItem[]>([]);
  const [sittings, setSittings] = useState<readonly AdminExamSittingItem[]>([]);
  const [products, setProducts] = useState<readonly AdminProductWithPricesItem[]>([]);

  // Discipline create form state
  const [discCode, setDiscCode] = useState<string>('');
  const [discName, setDiscName] = useState<string>('');
  const [discAmharicName, setDiscAmharicName] = useState<string>('');
  const [discQuestionCount, setDiscQuestionCount] = useState<string>('100');
  const [discDurationMinutes, setDiscDurationMinutes] = useState<string>('120');
  const [discLaunched, setDiscLaunched] = useState<boolean>(false);

  // Blueprint editor state
  const [editingBlueprintId, setEditingBlueprintId] = useState<string | null>(null);
  const [bpDisciplineId, setBpDisciplineId] = useState<string>('');
  const [bpSourceRef, setBpSourceRef] = useState<string>('');
  const [bpStatus, setBpStatus] = useState<ReviewStatus>('PUBLISHED');
  const [bpModules, setBpModules] = useState<readonly BlueprintModuleDraft[]>([
    { code: 'MOD_1', title: 'Core Fundamentals', amharicTitle: '', weightPercent: 50 },
    { code: 'MOD_2', title: 'Applied Practice', amharicTitle: '', weightPercent: 50 },
  ]);

  // Exam sitting form state
  const defaultDates = getDefaultAddisRange();
  const [editingSittingId, setEditingSittingId] = useState<string | null>(null);
  const [sittingCode, setSittingCode] = useState<string>('');
  const [sittingLabel, setSittingLabel] = useState<string>('');
  const [examStartLocal, setExamStartLocal] = useState<string>(defaultDates.start);
  const [examEndLocal, setExamEndLocal] = useState<string>(defaultDates.end);
  const [passFromLocal, setPassFromLocal] = useState<string>(defaultDates.passFrom);
  const [passUntilLocal, setPassUntilLocal] = useState<string>(defaultDates.passUntil);
  const [passMarkPercent, setPassMarkPercent] = useState<string>('50');
  const [sittingActive, setSittingActive] = useState<boolean>(true);

  // Product & Pricing form state
  const [prodCode, setProdCode] = useState<string>('');
  const [prodName, setProdName] = useState<string>('');
  const [prodDisciplineId, setProdDisciplineId] = useState<string>('');
  const [prodSittingId, setProdSittingId] = useState<string>('');
  const [priceProductId, setPriceProductId] = useState<string>('');
  const [priceAmountEtb, setPriceAmountEtb] = useState<string>('299.00');
  const [priceTaxEtb, setPriceTaxEtb] = useState<string>('');
  const [priceTaxInclusive, setPriceTaxInclusive] = useState<boolean>(true);
  const [priceEffectiveLocal, setPriceEffectiveLocal] = useState<string>(() =>
    utcIsoToAddisInputValue(new Date().toISOString()),
  );

  const loadAll = useCallback(async (): Promise<void> => {
    if (!allowed) return;
    setLoading(true);
    setError(null);
    try {
      const [discs, bps, sits, prods] = await props.withTokenRefresh((token) =>
        Promise.all([
          props.apiClient.adminListDisciplines(token),
          props.apiClient.adminListBlueprints(token),
          props.apiClient.adminListSittings(token),
          props.apiClient.adminListPricing(token),
        ]),
      );
      setDisciplines(discs);
      setBlueprints(bps);
      setSittings(sits);
      setProducts(prods);

      if (bpDisciplineId.length === 0 && discs[0] !== undefined) {
        setBpDisciplineId(discs[0].id);
      }
      if (prodSittingId.length === 0 && sits[0] !== undefined) {
        setProdSittingId(sits[0].id);
      }
      if (priceProductId.length === 0 && prods[0] !== undefined) {
        setPriceProductId(prods[0].id);
      }
    } catch (err: unknown) {
      setError(err instanceof ClientRequestError ? err.userMessage : 'Could not load admin data.');
    } finally {
      setLoading(false);
    }
  }, [allowed, bpDisciplineId.length, priceProductId.length, prodSittingId.length, props]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!allowed) {
    return (
      <section className="space-y-4 rounded-lg border border-danger bg-[var(--ep-color-danger-bg)] p-6">
        <div className="flex items-center gap-2 text-danger">
          <ShieldAlert className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <h1 className="text-[1.25rem] font-bold">Admin access required</h1>
        </div>
        <p className="text-[0.875rem] text-text">
          This area is restricted to the platform operator account.
        </p>
        <button
          type="button"
          onClick={props.onBackHome}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Back to Home</span>
        </button>
      </section>
    );
  }

  async function runMutation(action: () => Promise<void>, successMessage: string): Promise<void> {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      await loadAll();
      props.onCatalogChanged?.();
      setNotice(successMessage);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setError(err.userMessage);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Could not save changes.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateDiscipline(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const qCount = discQuestionCount.trim() ? Number(discQuestionCount.trim()) : null;
    const durMin = discDurationMinutes.trim() ? Number(discDurationMinutes.trim()) : null;
    await runMutation(async () => {
      await props.withTokenRefresh((token) =>
        props.apiClient.adminCreateDiscipline(token, {
          code: discCode.trim().toUpperCase(),
          name: discName.trim(),
          amharicName: discAmharicName.trim() || null,
          isLaunched: discLaunched,
          examQuestionCount: qCount,
          examDurationMinutes: durMin,
        }),
      );
      setDiscCode('');
      setDiscName('');
      setDiscAmharicName('');
      setDiscLaunched(false);
    }, 'Department created and recorded in audit log.');
  }

  async function handleToggleDisciplineLaunch(disc: AdminDisciplineItem): Promise<void> {
    await runMutation(
      async () => {
        await props.withTokenRefresh((token) =>
          props.apiClient.adminUpdateDiscipline(token, disc.id, {
            isLaunched: !disc.isLaunched,
          }),
        );
      },
      `${disc.name} is now ${!disc.isLaunched ? 'launched' : 'hidden from learners'}.`,
    );
  }

  async function handleSaveBlueprint(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const draftErr = validateBlueprintDrafts(bpModules);
    if (draftErr !== null) {
      setError(draftErr);
      return;
    }

    const formattedModules = bpModules.map((mod, idx) => ({
      code: mod.code.trim().toUpperCase(),
      title: mod.title.trim(),
      amharicTitle: mod.amharicTitle.trim() || null,
      weightPercent: mod.weightPercent,
      sortOrder: idx,
    }));

    if (editingBlueprintId !== null) {
      const targetId = editingBlueprintId;
      await runMutation(async () => {
        await props.withTokenRefresh((token) =>
          props.apiClient.adminUpdateBlueprint(token, targetId, {
            sourceRef: bpSourceRef.trim(),
            reviewStatus: bpStatus,
            modules: formattedModules,
          }),
        );
        setEditingBlueprintId(null);
      }, 'Blueprint updated with 100% weight check.');
      return;
    }

    await runMutation(async () => {
      await props.withTokenRefresh((token) =>
        props.apiClient.adminCreateBlueprint(token, {
          disciplineId: bpDisciplineId,
          sourceRef: bpSourceRef.trim(),
          reviewStatus: bpStatus,
          modules: formattedModules,
        }),
      );
      setBpSourceRef('');
    }, 'New blueprint version created.');
  }

  function loadBlueprintIntoEditor(bp: AdminBlueprintItem): void {
    setEditingBlueprintId(bp.id);
    setBpDisciplineId(bp.disciplineId);
    setBpSourceRef(bp.sourceRef);
    setBpStatus(bp.reviewStatus);
    setBpModules(
      bp.modules.map((m) => ({
        code: m.code,
        title: m.title,
        amharicTitle: m.amharicTitle ?? '',
        weightPercent: m.weightPercent,
      })),
    );
    setError(null);
    setNotice(null);
  }

  async function handleSaveSitting(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    await runMutation(
      async () => {
        const examWindowStart = addisInputValueToIsoOffset(examStartLocal, 'Exam window start');
        const examWindowEnd = addisInputValueToIsoOffset(examEndLocal, 'Exam window end');
        const passValidFrom = addisInputValueToIsoOffset(passFromLocal, 'Pass valid from');
        const passValidUntil = addisInputValueToIsoOffset(passUntilLocal, 'Pass valid until');
        const passMark = Number(passMarkPercent);

        if (editingSittingId !== null) {
          const targetId = editingSittingId;
          await props.withTokenRefresh((token) =>
            props.apiClient.adminUpdateSitting(token, targetId, {
              label: sittingLabel.trim(),
              examWindowStart,
              examWindowEnd,
              passValidFrom,
              passValidUntil,
              passMarkPercent: passMark,
              isActive: sittingActive,
            }),
          );
          setEditingSittingId(null);
        } else {
          await props.withTokenRefresh((token) =>
            props.apiClient.adminCreateSitting(token, {
              code: sittingCode.trim().toUpperCase(),
              label: sittingLabel.trim(),
              examWindowStart,
              examWindowEnd,
              passValidFrom,
              passValidUntil,
              passMarkPercent: passMark,
              isActive: sittingActive,
            }),
          );
          setSittingCode('');
          setSittingLabel('');
        }
      },
      editingSittingId !== null ? 'Exam sitting updated.' : 'Exam sitting created.',
    );
  }

  function loadSittingIntoEditor(sitting: AdminExamSittingItem): void {
    setEditingSittingId(sitting.id);
    setSittingCode(sitting.code);
    setSittingLabel(sitting.label);
    setExamStartLocal(utcIsoToAddisInputValue(sitting.examWindowStart));
    setExamEndLocal(utcIsoToAddisInputValue(sitting.examWindowEnd));
    setPassFromLocal(utcIsoToAddisInputValue(sitting.passValidFrom));
    setPassUntilLocal(utcIsoToAddisInputValue(sitting.passValidUntil));
    setPassMarkPercent(String(sitting.passMarkPercent));
    setSittingActive(sitting.isActive);
    setError(null);
    setNotice(null);
  }

  async function handleCreateProduct(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    await runMutation(async () => {
      const created = await props.withTokenRefresh((token) =>
        props.apiClient.adminCreateProduct(token, {
          code: prodCode.trim().toUpperCase(),
          name: prodName.trim(),
          disciplineId: prodDisciplineId.trim() || null,
          examSittingId: prodSittingId,
          isActive: true,
        }),
      );
      setProdCode('');
      setProdName('');
      setPriceProductId(created.id);
    }, 'Season Pass product created.');
  }

  async function handleToggleProductActive(product: AdminProductWithPricesItem): Promise<void> {
    await runMutation(
      async () => {
        await props.withTokenRefresh((token) =>
          props.apiClient.adminUpdateProduct(token, product.id, {
            isActive: !product.isActive,
          }),
        );
      },
      `${product.name} is now ${!product.isActive ? 'active' : 'inactive'}.`,
    );
  }

  async function handlePublishPriceVersion(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    await runMutation(async () => {
      const parsedPrice = parseEtbPriceDraft({
        amountEtb: priceAmountEtb,
        taxEtb: priceTaxEtb,
        isTaxInclusive: priceTaxInclusive,
      });
      const effectiveFrom = addisInputValueToIsoOffset(priceEffectiveLocal, 'Effective from');

      await props.withTokenRefresh((token) =>
        props.apiClient.adminCreatePriceVersion(token, {
          productId: priceProductId,
          amountMinor: parsedPrice.amountMinor,
          taxMinor: parsedPrice.taxMinor,
          isTaxInclusive: parsedPrice.isTaxInclusive,
          effectiveFrom,
        }),
      );
      setPriceTaxEtb('');
    }, 'New ETB price version published. Historical orders remain unchanged.');
  }

  const totalBlueprintWeight = sumBlueprintWeights(bpModules);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={props.onBackHome}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Back to Home</span>
        </button>

        <button
          type="button"
          disabled={loading || saving}
          onClick={() => void loadAll()}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <RefreshCw
            className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
        <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Operator Console</h1>
        <p className="mt-1 text-[0.875rem] text-muted">
          Manage departments, 100% syllabus blueprints, Africa/Addis_Ababa exam sittings, and ETB
          pricing. Every change writes an immutable audit log.
        </p>

        <div
          role="tablist"
          aria-label="Admin sections"
          className="mt-4 flex flex-wrap gap-2 border-b border-border pb-3"
        >
          {(
            [
              { id: 'disciplines', label: 'Disciplines', Icon: SlidersHorizontal },
              { id: 'blueprints', label: 'Blueprints', Icon: Layers },
              { id: 'sittings', label: 'Exam Sittings', Icon: Calendar },
              { id: 'pricing', label: 'ETB Pricing', Icon: Coins },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setError(null);
                setNotice(null);
              }}
              className={`inline-flex min-h-[48px] items-center gap-2 rounded-md border px-4 text-[0.875rem] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                tab === id
                  ? 'border-primary bg-primary text-on-primary'
                  : 'border-border bg-surface-alt text-text hover:bg-surface'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {error !== null && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3.5 text-[0.875rem] text-danger"
          >
            {error}
          </div>
        )}

        {notice !== null && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-md border border-success bg-[var(--ep-color-success-bg)] p-3.5 text-[0.875rem] text-success"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {tab === 'disciplines' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleCreateDiscipline(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <h2 className="text-[1.25rem] font-semibold text-text">Add Department / Discipline</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Code (e.g. CS, ACCT)</span>
                <input
                  type="text"
                  required
                  value={discCode}
                  onChange={(e) => setDiscCode(e.target.value)}
                  placeholder="CS"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Department Name</span>
                <input
                  type="text"
                  required
                  value={discName}
                  onChange={(e) => setDiscName(e.target.value)}
                  placeholder="Computer Science"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Amharic Name (optional)</span>
                <input
                  type="text"
                  value={discAmharicName}
                  onChange={(e) => setDiscAmharicName(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1 text-[0.875rem]">
                  <span className="font-medium text-text">Questions</span>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={discQuestionCount}
                    onChange={(e) => setDiscQuestionCount(e.target.value)}
                    className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                  />
                </label>

                <label className="block space-y-1 text-[0.875rem]">
                  <span className="font-medium text-text">Minutes</span>
                  <input
                    type="number"
                    min={10}
                    max={480}
                    value={discDurationMinutes}
                    onChange={(e) => setDiscDurationMinutes(e.target.value)}
                    className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                  />
                </label>
              </div>
            </div>

            <label className="inline-flex min-h-[48px] items-center gap-2 text-[0.875rem] font-medium text-text">
              <input
                type="checkbox"
                checked={discLaunched}
                onChange={(e) => setDiscLaunched(e.target.checked)}
                className="h-5 w-5"
              />
              <span>Launch immediately for learners</span>
            </label>

            <div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
              >
                <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Create Discipline</span>
              </button>
            </div>
          </form>

          <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h2 className="text-[1.25rem] font-semibold text-text">Existing Disciplines</h2>
            {disciplines.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No disciplines created yet.</p>
            ) : (
              <ul className="space-y-3">
                {disciplines.map((disc) => (
                  <li
                    key={disc.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-alt p-4"
                  >
                    <div>
                      <p className="text-[1rem] font-semibold text-text">
                        {disc.name} ({disc.code})
                      </p>
                      <p className="text-[0.875rem] text-muted">
                        {disc.isLaunched ? 'Launched' : 'Draft / Hidden'} ·{' '}
                        {disc.examQuestionCount ?? 'Default'} questions ·{' '}
                        {disc.examDurationMinutes ?? 'Default'} min
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleToggleDisciplineLaunch(disc)}
                      className={`inline-flex min-h-[48px] items-center rounded-md border px-4 text-[0.875rem] font-semibold ${
                        disc.isLaunched
                          ? 'border-border bg-surface text-text hover:bg-bg'
                          : 'border-primary bg-primary text-on-primary hover:bg-primary-hover'
                      }`}
                    >
                      {disc.isLaunched ? 'Unlaunch' : 'Launch Discipline'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'blueprints' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleSaveBlueprint(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1.25rem] font-semibold text-text">
                {editingBlueprintId !== null ? 'Edit Blueprint' : 'Create Blueprint Version'}
              </h2>
              {editingBlueprintId !== null && (
                <button
                  type="button"
                  onClick={() => setEditingBlueprintId(null)}
                  className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface-alt px-3 text-[0.875rem] font-semibold text-text"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Discipline</span>
                <select
                  required
                  disabled={editingBlueprintId !== null}
                  value={bpDisciplineId}
                  onChange={(e) => setBpDisciplineId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text disabled:opacity-60"
                >
                  <option value="">Select discipline...</option>
                  {disciplines.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Public Source Ref (MoE / Syllabus)</span>
                <input
                  type="text"
                  required
                  value={bpSourceRef}
                  onChange={(e) => setBpSourceRef(e.target.value)}
                  placeholder="https://moe.gov.et/..."
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Status</span>
                <select
                  value={bpStatus}
                  onChange={(e) => setBpStatus(e.target.value as ReviewStatus)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="PUBLISHED">PUBLISHED</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="ARCHIVED">ARCHIVED</option>
                </select>
              </label>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[0.875rem] font-semibold text-text">
                  Topic Weights (Must equal 100%)
                </span>
                <span
                  className={`rounded-sm border px-2.5 py-1 text-[0.875rem] font-semibold ${
                    totalBlueprintWeight === 100
                      ? 'border-success bg-[var(--ep-color-success-bg)] text-success'
                      : 'border-warning bg-[var(--ep-color-warning-bg)] text-warning'
                  }`}
                >
                  Total: {totalBlueprintWeight}%
                </span>
              </div>

              {bpModules.map((mod, idx) => (
                <div
                  key={idx}
                  className="grid gap-2 rounded-md border border-border bg-surface-alt p-3 sm:grid-cols-[120px_1fr_96px_48px]"
                >
                  <input
                    type="text"
                    required
                    aria-label={`Topic ${idx + 1} code`}
                    value={mod.code}
                    onChange={(e) =>
                      setBpModules((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, code: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="CODE"
                    className="min-h-[48px] rounded-md border border-border bg-surface px-2.5 text-[0.875rem] text-text"
                  />
                  <input
                    type="text"
                    required
                    aria-label={`Topic ${idx + 1} title`}
                    value={mod.title}
                    onChange={(e) =>
                      setBpModules((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Topic title"
                    className="min-h-[48px] rounded-md border border-border bg-surface px-2.5 text-[0.875rem] text-text"
                  />
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    aria-label={`Topic ${idx + 1} weight percent`}
                    value={mod.weightPercent}
                    onChange={(e) =>
                      setBpModules((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, weightPercent: Number(e.target.value) } : item,
                        ),
                      )
                    }
                    className="min-h-[48px] rounded-md border border-border bg-surface px-2.5 text-[0.875rem] text-text"
                  />
                  <button
                    type="button"
                    aria-label={`Remove topic ${idx + 1}`}
                    disabled={bpModules.length <= 1}
                    onClick={() => setBpModules((prev) => prev.filter((_, i) => i !== idx))}
                    className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface text-danger disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ))}

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setBpModules((prev) => [
                      ...prev,
                      {
                        code: `MOD_${prev.length + 1}`,
                        title: '',
                        amharicTitle: '',
                        weightPercent: 0,
                      },
                    ])
                  }
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text"
                >
                  <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Add Topic</span>
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[48px] items-center rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
                >
                  {editingBlueprintId !== null ? 'Save Blueprint Changes' : 'Save Blueprint'}
                </button>
              </div>
            </div>
          </form>

          <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h2 className="text-[1.25rem] font-semibold text-text">Saved Blueprints</h2>
            {blueprints.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No blueprints saved yet.</p>
            ) : (
              <ul className="space-y-3">
                {blueprints.map((bp) => (
                  <li
                    key={bp.id}
                    className="space-y-2 rounded-md border border-border bg-surface-alt p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[1rem] font-semibold text-text">
                          {bp.disciplineName} · v{bp.versionNumber} ({bp.reviewStatus})
                        </p>
                        <p className="text-[0.875rem] text-muted">Source: {bp.sourceRef}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => loadBlueprintIntoEditor(bp)}
                        className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-bg"
                      >
                        Edit Weights
                      </button>
                    </div>
                    <p className="text-[0.875rem] text-text">
                      {bp.modules.map((m) => `${m.title} (${m.weightPercent}%)`).join(' · ')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'sittings' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleSaveSitting(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1.25rem] font-semibold text-text">
                {editingSittingId !== null
                  ? 'Edit Exam Sitting (Africa/Addis_Ababa)'
                  : 'Add Exam Sitting (Africa/Addis_Ababa)'}
              </h2>
              {editingSittingId !== null && (
                <button
                  type="button"
                  onClick={() => setEditingSittingId(null)}
                  className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface-alt px-3 text-[0.875rem] font-semibold text-text"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Sitting Code</span>
                <input
                  type="text"
                  required
                  disabled={editingSittingId !== null}
                  value={sittingCode}
                  onChange={(e) => setSittingCode(e.target.value)}
                  placeholder="EAES_2027_JUNE"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text disabled:opacity-60"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Display Label</span>
                <input
                  type="text"
                  required
                  value={sittingLabel}
                  onChange={(e) => setSittingLabel(e.target.value)}
                  placeholder="2027 June National Exit Exam"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Exam Window Start (EAT, UTC+3)</span>
                <input
                  type="datetime-local"
                  required
                  value={examStartLocal}
                  onChange={(e) => setExamStartLocal(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Exam Window End (EAT, UTC+3)</span>
                <input
                  type="datetime-local"
                  required
                  value={examEndLocal}
                  onChange={(e) => setExamEndLocal(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Pass Valid From (EAT, UTC+3)</span>
                <input
                  type="datetime-local"
                  required
                  value={passFromLocal}
                  onChange={(e) => setPassFromLocal(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Pass Valid Until (EAT, UTC+3)</span>
                <input
                  type="datetime-local"
                  required
                  value={passUntilLocal}
                  onChange={(e) => setPassUntilLocal(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Pass Mark (%)</span>
                <input
                  type="number"
                  required
                  min={1}
                  max={100}
                  value={passMarkPercent}
                  onChange={(e) => setPassMarkPercent(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="inline-flex min-h-[48px] items-center gap-2 self-end text-[0.875rem] font-medium text-text">
                <input
                  type="checkbox"
                  checked={sittingActive}
                  onChange={(e) => setSittingActive(e.target.checked)}
                  className="h-5 w-5"
                />
                <span>Sitting Active</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[48px] items-center rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
            >
              {editingSittingId !== null ? 'Update Exam Sitting' : 'Create Exam Sitting'}
            </button>
          </form>

          <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h2 className="text-[1.25rem] font-semibold text-text">Exam Sittings</h2>
            {sittings.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No exam sittings configured yet.</p>
            ) : (
              <ul className="space-y-3">
                {sittings.map((s) => (
                  <li
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-alt p-4"
                  >
                    <div className="space-y-1 text-[0.875rem]">
                      <p className="text-[1rem] font-semibold text-text">
                        {s.label} ({s.code})
                      </p>
                      <p className="text-muted">
                        Exam: {formatAddisWithGeez(s.examWindowStart)} –{' '}
                        {formatAddisWithGeez(s.examWindowEnd)}
                      </p>
                      <p className="text-muted">
                        Pass Valid Until: {formatAddisWithGeez(s.passValidUntil)} · Pass Mark:{' '}
                        {s.passMarkPercent}% · {s.isActive ? 'Active' : 'Inactive'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => loadSittingIntoEditor(s)}
                      className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-bg"
                    >
                      Edit Dates
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'pricing' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleCreateProduct(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <h2 className="text-[1.25rem] font-semibold text-text">Create Season Pass Product</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Product Code</span>
                <input
                  type="text"
                  required
                  value={prodCode}
                  onChange={(e) => setProdCode(e.target.value)}
                  placeholder="SEASON_PASS_2027"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Product Name</span>
                <input
                  type="text"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="2027 Season Pass"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Exam Sitting</span>
                <select
                  required
                  value={prodSittingId}
                  onChange={(e) => setProdSittingId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="">Select sitting...</option>
                  {sittings.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Discipline (optional, blank = all)</span>
                <select
                  value={prodDisciplineId}
                  onChange={(e) => setProdDisciplineId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="">All Disciplines</option>
                  {disciplines.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-surface disabled:opacity-60"
            >
              Create Product
            </button>
          </form>

          <form
            onSubmit={(e) => void handlePublishPriceVersion(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <h2 className="text-[1.25rem] font-semibold text-text">
              Publish New ETB Price Version
            </h2>
            <p className="text-[0.875rem] text-muted">
              Each update creates a new immutable PriceVersion in ETB santim. Existing student
              orders keep their original price.
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Product</span>
                <select
                  required
                  value={priceProductId}
                  onChange={(e) => setPriceProductId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="">Select product...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Effective From (EAT, UTC+3)</span>
                <input
                  type="datetime-local"
                  required
                  value={priceEffectiveLocal}
                  onChange={(e) => setPriceEffectiveLocal(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Price (ETB, e.g. 299.00)</span>
                <input
                  type="text"
                  required
                  value={priceAmountEtb}
                  onChange={(e) => setPriceAmountEtb(e.target.value)}
                  placeholder="299.00"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Tax (ETB, blank = auto 15% VAT)</span>
                <input
                  type="text"
                  value={priceTaxEtb}
                  onChange={(e) => setPriceTaxEtb(e.target.value)}
                  placeholder="Auto 15% VAT"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>
            </div>

            <label className="inline-flex min-h-[48px] items-center gap-2 text-[0.875rem] font-medium text-text">
              <input
                type="checkbox"
                checked={priceTaxInclusive}
                onChange={(e) => setPriceTaxInclusive(e.target.checked)}
                className="h-5 w-5"
              />
              <span>Price is VAT-inclusive</span>
            </label>

            <div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[48px] items-center rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
              >
                Publish ETB Price
              </button>
            </div>
          </form>

          <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h2 className="text-[1.25rem] font-semibold text-text">Products &amp; Price History</h2>
            {products.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No products configured yet.</p>
            ) : (
              <ul className="space-y-3">
                {products.map((prod) => (
                  <li
                    key={prod.id}
                    className="space-y-2 rounded-md border border-border bg-surface-alt p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[1rem] font-semibold text-text">
                          {prod.name} ({prod.code})
                        </p>
                        <p className="text-[0.875rem] text-muted">
                          Status: {prod.isActive ? 'Active' : 'Inactive'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleToggleProductActive(prod)}
                        className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-bg"
                      >
                        {prod.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                    {prod.priceVersions.length === 0 ? (
                      <p className="text-[0.875rem] text-muted">No price versions yet.</p>
                    ) : (
                      <ul className="space-y-1 text-[0.875rem] text-text">
                        {prod.priceVersions.map((pv) => (
                          <li
                            key={pv.id}
                            className="rounded border border-border bg-surface px-3 py-2"
                          >
                            <span className="font-semibold">{formatEtb(pv.amountMinor)}</span> (tax{' '}
                            {formatEtb(pv.taxMinor)},{' '}
                            {pv.isTaxInclusive ? 'VAT-inclusive' : 'VAT-exclusive'}) · Effective:{' '}
                            {formatAddisWithGeez(pv.effectiveFrom)}
                            {pv.effectiveUntil !== null
                              ? ` → ${formatAddisWithGeez(pv.effectiveUntil)}`
                              : ' (Current)'}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
