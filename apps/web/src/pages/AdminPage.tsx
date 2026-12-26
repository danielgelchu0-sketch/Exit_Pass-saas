import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Banknote,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Coins,
  Eye,
  Layers,
  PackageCheck,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { AdminOrdersPanel } from '../components/AdminOrdersPanel.tsx';
import { AdminPaymentsPage } from './AdminPaymentsPage.tsx';
import { MathContent } from '../components/MathContent.tsx';
import {
  ClientRequestError,
  type AdminBlueprintItem,
  type AdminDisciplineItem,
  type AdminExamSittingItem,
  type AdminKatexPreviewResponse,
  type AdminMockExamItem,
  type AdminProductWithPricesItem,
  type AdminQuestionItem,
  type ExitPassApiClient,
  type LicenceStatus,
  type ReviewStatus,
} from '../lib/api-client.ts';
import {
  addisInputValueToIsoOffset,
  createDefaultOptionDrafts,
  formatAddisWithGeez,
  formatEtb,
  isAdminRole,
  parseBulkQuestionImportJson,
  parseEtbPriceDraft,
  sumBlueprintWeights,
  utcIsoToAddisInputValue,
  validateBlueprintDrafts,
  validateQuestionDraft,
  type BlueprintModuleDraft,
  type QuestionOptionDraft,
} from '../lib/admin-helpers.ts';

type AdminTab =
  | 'disciplines'
  | 'blueprints'
  | 'questions'
  | 'mocks'
  | 'sittings'
  | 'pricing'
  | 'orders'
  | 'payments';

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
  const [questions, setQuestions] = useState<readonly AdminQuestionItem[]>([]);
  const [mocks, setMocks] = useState<readonly AdminMockExamItem[]>([]);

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
  const [priceAmountEtb, setPriceAmountEtb] = useState<string>('99.00');
  const [priceTaxEtb, setPriceTaxEtb] = useState<string>('');
  const [priceTaxInclusive, setPriceTaxInclusive] = useState<boolean>(true);
  const [priceEffectiveLocal, setPriceEffectiveLocal] = useState<string>(() =>
    utcIsoToAddisInputValue(new Date().toISOString()),
  );

  // Question authoring & bulk import state
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [qDisciplineId, setQDisciplineId] = useState<string>('');
  const [qModuleId, setQModuleId] = useState<string>('');
  const [qStemMarkdown, setQStemMarkdown] = useState<string>('');
  const [qProvenanceNote, setQProvenanceNote] = useState<string>('');
  const [qLicenceStatus, setQLicenceStatus] = useState<LicenceStatus>('ORIGINAL_OWNED');
  const [qMediaObjectKey, setQMediaObjectKey] = useState<string>('');
  const [qMediaAltText, setQMediaAltText] = useState<string>('');
  const [qOptions, setQOptions] =
    useState<readonly QuestionOptionDraft[]>(createDefaultOptionDrafts);
  const [qRationaleMarkdown, setQRationaleMarkdown] = useState<string>('');
  const [qAmharicNotes, setQAmharicNotes] = useState<string>('');
  const [qPublishNow, setQPublishNow] = useState<boolean>(false);
  const [qStatusFilter, setQStatusFilter] = useState<'ALL' | 'DRAFT' | 'PUBLISHED'>('ALL');
  const [qPreview, setQPreview] = useState<AdminKatexPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [bulkJsonText, setBulkJsonText] = useState<string>('');
  const [bulkBlueprintId, setBulkBlueprintId] = useState<string>('');
  const [bulkPublishNow, setBulkPublishNow] = useState<boolean>(false);

  // Mock Exam authoring & offline pack rebuild state
  const [editingMockId, setEditingMockId] = useState<string | null>(null);
  const [mockDisciplineId, setMockDisciplineId] = useState<string>('');
  const [mockBlueprintId, setMockBlueprintId] = useState<string>('');
  const [mockTitle, setMockTitle] = useState<string>('');
  const [mockExamYear, setMockExamYear] = useState<string>('');
  const [mockDurationMinutes, setMockDurationMinutes] = useState<string>('120');
  const [mockFreeEligible, setMockFreeEligible] = useState<boolean>(false);
  const [mockPublishNow, setMockPublishNow] = useState<boolean>(false);
  const [mockSelectedQuestionIds, setMockSelectedQuestionIds] = useState<readonly string[]>([]);
  const [packBuildDisciplineId, setPackBuildDisciplineId] = useState<string>('');

  const loadAll = useCallback(async (): Promise<void> => {
    if (!allowed) return;
    setLoading(true);
    setError(null);
    try {
      const [discs, bps, sits, prods, qs, ms] = await props.withTokenRefresh((token) =>
        Promise.all([
          props.apiClient.adminListDisciplines(token),
          props.apiClient.adminListBlueprints(token),
          props.apiClient.adminListSittings(token),
          props.apiClient.adminListPricing(token),
          props.apiClient.adminListQuestions(token, { limit: 200 }),
          props.apiClient.adminListMocks(token),
        ]),
      );
      setDisciplines(discs);
      setBlueprints(bps);
      setSittings(sits);
      setProducts(prods);
      setQuestions(qs);
      setMocks(ms);

      if (bpDisciplineId.length === 0 && discs[0] !== undefined) {
        setBpDisciplineId(discs[0].id);
      }
      if (qDisciplineId.length === 0 && discs[0] !== undefined) {
        setQDisciplineId(discs[0].id);
      }
      if (mockDisciplineId.length === 0 && discs[0] !== undefined) {
        setMockDisciplineId(discs[0].id);
      }
      if (packBuildDisciplineId.length === 0 && discs[0] !== undefined) {
        setPackBuildDisciplineId(discs[0].id);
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
  }, [
    allowed,
    bpDisciplineId.length,
    mockDisciplineId.length,
    packBuildDisciplineId.length,
    priceProductId.length,
    prodSittingId.length,
    props,
    qDisciplineId.length,
  ]);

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

  if (window.location.pathname === '/admin/payments') {
    return <AdminPaymentsPage withTokenRefresh={props.withTokenRefresh} />;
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

  function resetQuestionForm(): void {
    setEditingQuestionId(null);
    setQStemMarkdown('');
    setQProvenanceNote('');
    setQLicenceStatus('ORIGINAL_OWNED');
    setQMediaObjectKey('');
    setQMediaAltText('');
    setQOptions(createDefaultOptionDrafts());
    setQRationaleMarkdown('');
    setQAmharicNotes('');
    setQPublishNow(false);
    setQPreview(null);
  }

  function loadQuestionIntoEditor(q: AdminQuestionItem): void {
    setEditingQuestionId(q.id);
    setQDisciplineId(q.disciplineId);
    setQModuleId(q.blueprintModuleId);
    setQStemMarkdown(q.stemMarkdown);
    setQProvenanceNote(q.provenanceNote);
    setQLicenceStatus(q.licenceStatus);
    setQMediaObjectKey(q.mediaObjectKey ?? '');
    setQMediaAltText(q.mediaAltText ?? '');
    setQOptions(
      q.options.map((opt) => ({
        optionIndex: opt.optionIndex,
        label: opt.label,
        bodyMarkdown: opt.bodyMarkdown,
        isCorrect: opt.isCorrect,
      })),
    );
    setQRationaleMarkdown(q.explanation?.rationaleMarkdown ?? '');
    setQAmharicNotes(q.explanation?.amharicConceptNotes ?? '');
    setQPublishNow(q.reviewStatus === 'PUBLISHED');
    setQPreview({
      stemRenderedHtml: q.stemRenderedHtml,
      options: q.options.map((opt) => ({
        optionIndex: opt.optionIndex,
        bodyRenderedHtml: opt.bodyRenderedHtml ?? opt.bodyMarkdown,
      })),
      rationaleHtml: q.explanation?.rationaleHtml ?? null,
    });
    setError(null);
    setNotice(null);
  }

  async function handlePreviewKatex(): Promise<void> {
    setPreviewLoading(true);
    setError(null);
    try {
      const preview = await props.withTokenRefresh((token) =>
        props.apiClient.adminPreviewQuestionKatex(token, {
          stemMarkdown: qStemMarkdown,
          options: qOptions.map((o) => ({
            optionIndex: o.optionIndex,
            bodyMarkdown: o.bodyMarkdown,
          })),
          rationaleMarkdown: qRationaleMarkdown,
        }),
      );
      setQPreview(preview);
    } catch (err: unknown) {
      setError(
        err instanceof ClientRequestError
          ? err.userMessage
          : 'Could not render KaTeX preview. Check $...$ or $$...$$ syntax.',
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleSaveQuestion(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const draftErr = validateQuestionDraft({
      disciplineId: qDisciplineId,
      blueprintModuleId: qModuleId,
      stemMarkdown: qStemMarkdown,
      provenanceNote: qProvenanceNote,
      licenceStatus: qLicenceStatus,
      mediaObjectKey: qMediaObjectKey,
      mediaAltText: qMediaAltText,
      options: qOptions,
      rationaleMarkdown: qRationaleMarkdown,
      publishNow: editingQuestionId === null ? qPublishNow : false,
    });
    if (draftErr !== null) {
      setError(draftErr);
      return;
    }

    const optionsPayload = qOptions.map((o) => ({
      optionIndex: o.optionIndex,
      label: o.label.trim(),
      bodyMarkdown: o.bodyMarkdown.trim(),
      isCorrect: o.isCorrect,
    }));
    const explanationPayload = {
      rationaleMarkdown: qRationaleMarkdown.trim(),
      amharicConceptNotes: qAmharicNotes.trim() || null,
    };

    if (editingQuestionId !== null) {
      const targetId = editingQuestionId;
      await runMutation(async () => {
        await props.withTokenRefresh((token) =>
          props.apiClient.adminUpdateQuestion(token, targetId, {
            blueprintModuleId: qModuleId,
            stemMarkdown: qStemMarkdown.trim(),
            mediaObjectKey: qMediaObjectKey.trim() || null,
            mediaAltText: qMediaAltText.trim() || null,
            provenanceNote: qProvenanceNote.trim(),
            licenceStatus: qLicenceStatus,
            options: optionsPayload,
            explanation: explanationPayload,
          }),
        );
        resetQuestionForm();
      }, 'Question updated as a new version with KaTeX pre-rendered.');
      return;
    }

    await runMutation(
      async () => {
        await props.withTokenRefresh((token) =>
          props.apiClient.adminCreateQuestion(token, {
            disciplineId: qDisciplineId,
            blueprintModuleId: qModuleId,
            stemMarkdown: qStemMarkdown.trim(),
            mediaObjectKey: qMediaObjectKey.trim() || null,
            mediaAltText: qMediaAltText.trim() || null,
            provenanceNote: qProvenanceNote.trim(),
            licenceStatus: qLicenceStatus,
            options: optionsPayload,
            explanation: explanationPayload,
            publishNow: qPublishNow,
          }),
        );
        resetQuestionForm();
      },
      qPublishNow ? 'Question created and published.' : 'Question saved as DRAFT.',
    );
  }

  async function handlePublishQuestion(questionId: string): Promise<void> {
    await runMutation(async () => {
      await props.withTokenRefresh((token) =>
        props.apiClient.adminPublishQuestion(token, questionId),
      );
    }, 'Question published directly to learners.');
  }

  async function handleBulkImportSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!qDisciplineId) {
      setError('Select a discipline before importing.');
      return;
    }
    let parsedQuestions;
    try {
      parsedQuestions = parseBulkQuestionImportJson(bulkJsonText);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Invalid bulk import JSON.');
      return;
    }

    let summaryMessage = 'Questions imported.';
    await runMutation(async () => {
      const res = await props.withTokenRefresh((token) =>
        props.apiClient.adminBulkImportQuestions(token, {
          disciplineId: qDisciplineId,
          blueprintId: bulkBlueprintId.trim() || null,
          publishNow: bulkPublishNow,
          questions: parsedQuestions,
        }),
      );
      summaryMessage = `Imported ${res.importedCount} question(s): ${res.publishedCount} published, ${res.draftCount} draft.`;
      setBulkJsonText('');
    }, '');
    setNotice((prev) => (prev !== null ? summaryMessage : prev));
  }

  async function handleBulkJsonFileSelected(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setBulkJsonText(text);
      setError(null);
    } catch {
      setError('Could not read the selected JSON file.');
    }
  }

  function resetMockForm(): void {
    setEditingMockId(null);
    setMockTitle('');
    setMockExamYear('');
    setMockDurationMinutes('120');
    setMockFreeEligible(false);
    setMockPublishNow(false);
    setMockSelectedQuestionIds([]);
  }

  function loadMockIntoEditor(mock: AdminMockExamItem): void {
    setEditingMockId(mock.id);
    setMockDisciplineId(mock.disciplineId);
    setMockBlueprintId(mock.blueprintId);
    setMockTitle(mock.title);
    setMockExamYear(
      mock.examYear !== null && mock.examYear !== undefined ? String(mock.examYear) : '',
    );
    setMockDurationMinutes(String(mock.durationMinutes));
    setMockFreeEligible(mock.isFreeEligible);
    setMockPublishNow(mock.reviewStatus === 'PUBLISHED');
    setMockSelectedQuestionIds(mock.items.map((item) => item.questionId));
    setError(null);
    setNotice(null);
  }

  function toggleMockQuestionId(questionId: string): void {
    setMockSelectedQuestionIds((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  }

  function moveMockQuestionId(index: number, delta: -1 | 1): void {
    setMockSelectedQuestionIds((prev) => {
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= prev.length) return prev;
      const copy = [...prev];
      const current = copy[index];
      const swapped = copy[targetIndex];
      if (current === undefined || swapped === undefined) return prev;
      copy[index] = swapped;
      copy[targetIndex] = current;
      return copy;
    });
  }

  async function handleSaveMock(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const duration = Number(mockDurationMinutes);
    if (!mockDisciplineId || !mockBlueprintId) {
      setError('Select a discipline and blueprint for the mock exam.');
      return;
    }
    if (!mockTitle.trim()) {
      setError('Enter a mock exam title.');
      return;
    }
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) {
      setError('Duration must be a whole number between 5 and 480 minutes.');
      return;
    }
    const trimmedYear = mockExamYear.trim();
    const parsedYear = trimmedYear.length > 0 ? Number(trimmedYear) : null;
    if (
      parsedYear !== null &&
      (!Number.isInteger(parsedYear) || parsedYear < 2020 || parsedYear > 2035)
    ) {
      setError('Exam Year must be a valid year between 2020 and 2035 (or leave blank).');
      return;
    }
    if (mockSelectedQuestionIds.length === 0) {
      setError('Select at least 1 question for this mock exam.');
      return;
    }

    if (editingMockId !== null) {
      const targetId = editingMockId;
      await runMutation(async () => {
        await props.withTokenRefresh((token) =>
          props.apiClient.adminUpdateMock(token, targetId, {
            blueprintId: mockBlueprintId,
            title: mockTitle.trim(),
            examYear: parsedYear,
            isFreeEligible: mockFreeEligible,
            durationMinutes: duration,
            questionIds: mockSelectedQuestionIds,
          }),
        );
        resetMockForm();
      }, 'Mock exam updated.');
      return;
    }

    await runMutation(
      async () => {
        await props.withTokenRefresh((token) =>
          props.apiClient.adminCreateMock(token, {
            disciplineId: mockDisciplineId,
            blueprintId: mockBlueprintId,
            title: mockTitle.trim(),
            examYear: parsedYear,
            isFreeEligible: mockFreeEligible,
            durationMinutes: duration,
            questionIds: mockSelectedQuestionIds,
            publishNow: mockPublishNow,
          }),
        );
        resetMockForm();
      },
      mockPublishNow ? 'Mock exam created and published to learners.' : 'Mock exam saved as DRAFT.',
    );
  }

  async function handlePublishMock(mockId: string): Promise<void> {
    await runMutation(async () => {
      await props.withTokenRefresh((token) => props.apiClient.adminPublishMock(token, mockId));
    }, 'Mock exam published directly to learners.');
  }

  async function handleRebuildOfflinePack(): Promise<void> {
    if (!packBuildDisciplineId) {
      setError('Select a discipline to rebuild its offline pack.');
      return;
    }
    let buildMessage = 'Offline pack rebuilt.';
    await runMutation(async () => {
      const res = await props.withTokenRefresh((token) =>
        props.apiClient.adminBuildOfflinePack(token, packBuildDisciplineId),
      );
      buildMessage = `Offline pack build queued/completed (ID: ${res.jobId}).`;
    }, '');
    setNotice((prev) => (prev !== null ? buildMessage : prev));
  }

  const totalBlueprintWeight = sumBlueprintWeights(bpModules);
  const questionDisciplineBlueprints = blueprints.filter((b) => b.disciplineId === qDisciplineId);
  const availableQuestionModules = questionDisciplineBlueprints.flatMap((bp) =>
    bp.modules.map((m) => ({ ...m, blueprintVersion: bp.versionNumber })),
  );
  const filteredAdminQuestions = questions.filter(
    (q) =>
      (!qDisciplineId || q.disciplineId === qDisciplineId) &&
      (qStatusFilter === 'ALL' || q.reviewStatus === qStatusFilter),
  );
  const mockDisciplineBlueprints = blueprints.filter((b) => b.disciplineId === mockDisciplineId);
  const mockDisciplineQuestions = questions.filter((q) => q.disciplineId === mockDisciplineId);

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
          className="mt-4 flex flex-wrap border-b border-border"
        >
          {(
            [
              { id: 'disciplines', label: 'Disciplines', Icon: SlidersHorizontal },
              { id: 'blueprints', label: 'Blueprints', Icon: Layers },
              { id: 'questions', label: 'Questions & Import', Icon: BookOpen },
              { id: 'mocks', label: 'Mock Exams', Icon: ClipboardList },
              { id: 'sittings', label: 'Exam Sittings', Icon: Calendar },
              { id: 'pricing', label: 'ETB Pricing', Icon: Coins },
              { id: 'orders', label: 'Orders & Chapa', Icon: Receipt },
              { id: 'payments', label: 'Manual Payments & Vouchers', Icon: Banknote },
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
              className={`ep-tab gap-2 ${tab === id ? 'ep-tab-active' : ''}`}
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

      {tab === 'orders' && (
        <AdminOrdersPanel
          apiClient={props.apiClient}
          withTokenRefresh={props.withTokenRefresh}
          onError={setError}
          onNotice={setNotice}
        />
      )}

      {tab === 'payments' && (
        <AdminPaymentsPage withTokenRefresh={props.withTokenRefresh} />
      )}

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

      {tab === 'questions' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleSaveQuestion(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1.25rem] font-semibold text-text">
                {editingQuestionId !== null ? 'Edit Question (New Version)' : 'Create Question'}
              </h2>
              {editingQuestionId !== null && (
                <button
                  type="button"
                  onClick={resetQuestionForm}
                  className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface-alt px-3 text-[0.875rem] font-semibold text-text hover:bg-surface"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Discipline</span>
                <select
                  required
                  disabled={editingQuestionId !== null}
                  value={qDisciplineId}
                  onChange={(e) => {
                    setQDisciplineId(e.target.value);
                    setQModuleId('');
                    setBulkBlueprintId('');
                  }}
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
                <span className="font-medium text-text">Blueprint Topic Module</span>
                <select
                  required
                  value={qModuleId}
                  onChange={(e) => setQModuleId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="">Select module...</option>
                  {availableQuestionModules.map((m) => (
                    <option key={m.id} value={m.id}>
                      v{m.blueprintVersion} · {m.code} — {m.title} ({m.weightPercent}%)
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Licence Status</span>
                <select
                  value={qLicenceStatus}
                  onChange={(e) => setQLicenceStatus(e.target.value as LicenceStatus)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="ORIGINAL_OWNED">ORIGINAL_OWNED (Publishable)</option>
                  <option value="LICENSED_PARTNER">LICENSED_PARTNER (Publishable)</option>
                  <option value="UNVERIFIED">UNVERIFIED (Draft only)</option>
                  <option value="REJECTED">REJECTED (Blocked)</option>
                </select>
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Provenance / Source Note</span>
                <input
                  type="text"
                  required
                  value={qProvenanceNote}
                  onChange={(e) => setQProvenanceNote(e.target.value)}
                  placeholder="Original SME item — MoE Blueprint 2026"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Media Object Key (optional)</span>
                <input
                  type="text"
                  value={qMediaObjectKey}
                  onChange={(e) => setQMediaObjectKey(e.target.value)}
                  placeholder="media/cs/tree-diagram.png"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">
                  Media Alt Text {qMediaObjectKey.trim() ? '(required)' : '(optional)'}
                </span>
                <input
                  type="text"
                  value={qMediaAltText}
                  onChange={(e) => setQMediaAltText(e.target.value)}
                  placeholder="Binary search tree diagram"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>
            </div>

            <label className="block space-y-1 text-[0.875rem]">
              <span className="font-medium text-text">
                Question Stem Markdown (use $...$ or $$...$$ for KaTeX math)
              </span>
              <textarea
                required
                rows={3}
                value={qStemMarkdown}
                onChange={(e) => setQStemMarkdown(e.target.value)}
                placeholder="What is the time complexity of binary search on $n$ sorted items?"
                className="w-full rounded-md border border-border bg-bg p-3 text-[1rem] text-text"
              />
            </label>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[0.875rem] font-semibold text-text">Answer Options</span>
                <button
                  type="button"
                  onClick={() =>
                    setQOptions((prev) => {
                      if (prev.length >= 10) return prev;
                      const nextIdx = prev.length;
                      const label = String.fromCharCode(65 + nextIdx);
                      return [
                        ...prev,
                        { optionIndex: nextIdx, label, bodyMarkdown: '', isCorrect: false },
                      ];
                    })
                  }
                  className="inline-flex min-h-[48px] items-center gap-1 rounded-md border border-border bg-surface-alt px-3 text-[0.875rem] font-semibold text-text hover:bg-surface"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Add Option</span>
                </button>
              </div>

              {qOptions.map((opt, idx) => (
                <div
                  key={opt.optionIndex}
                  className="grid gap-2 rounded-md border border-border bg-surface-alt p-3 sm:grid-cols-[72px_1fr_auto_auto] sm:items-center"
                >
                  <input
                    type="text"
                    aria-label={`Option ${idx + 1} label`}
                    value={opt.label}
                    onChange={(e) =>
                      setQOptions((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, label: e.target.value } : o)),
                      )
                    }
                    className="min-h-[48px] rounded-md border border-border bg-bg px-2 text-center text-[1rem] font-semibold text-text"
                  />
                  <input
                    type="text"
                    aria-label={`Option ${opt.label} markdown`}
                    value={opt.bodyMarkdown}
                    onChange={(e) =>
                      setQOptions((prev) =>
                        prev.map((o, i) =>
                          i === idx ? { ...o, bodyMarkdown: e.target.value } : o,
                        ),
                      )
                    }
                    placeholder="Option text (supports $...$)"
                    className="min-h-[48px] rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                  />
                  <label className="inline-flex min-h-[48px] items-center gap-2 px-2 text-[0.875rem] font-medium text-text">
                    <input
                      type="radio"
                      name="admin-correct-option"
                      checked={opt.isCorrect}
                      onChange={() =>
                        setQOptions((prev) => prev.map((o, i) => ({ ...o, isCorrect: i === idx })))
                      }
                      className="h-5 w-5"
                    />
                    <span>Correct</span>
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove option ${opt.label}`}
                    disabled={qOptions.length <= 2}
                    onClick={() =>
                      setQOptions((prev) =>
                        prev
                          .filter((_, i) => i !== idx)
                          .map((o, nextIdx) => ({ ...o, optionIndex: nextIdx })),
                      )
                    }
                    className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-md border border-border bg-surface text-danger hover:bg-bg disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">
                  Explanation Rationale (Markdown/KaTeX)
                </span>
                <textarea
                  required
                  rows={3}
                  value={qRationaleMarkdown}
                  onChange={(e) => setQRationaleMarkdown(e.target.value)}
                  placeholder="Each comparison halves the remaining search space, giving $O(\\log n)$."
                  className="w-full rounded-md border border-border bg-bg p-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Amharic Concept Note (optional)</span>
                <textarea
                  rows={3}
                  lang="am"
                  value={qAmharicNotes}
                  onChange={(e) => setQAmharicNotes(e.target.value)}
                  placeholder="Optional note"
                  className="w-full rounded-md border border-border bg-bg p-3 text-[1rem] text-text"
                />
              </label>
            </div>

            {editingQuestionId === null && (
              <label className="inline-flex min-h-[48px] items-center gap-2 text-[0.875rem] font-medium text-text">
                <input
                  type="checkbox"
                  checked={qPublishNow}
                  onChange={(e) => setQPublishNow(e.target.checked)}
                  className="h-5 w-5"
                />
                <span>Publish immediately (requires ORIGINAL_OWNED or LICENSED_PARTNER)</span>
              </label>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={previewLoading || saving}
                onClick={() => void handlePreviewKatex()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-surface disabled:opacity-60"
              >
                <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{previewLoading ? 'Rendering...' : 'Preview Math (KaTeX)'}</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[48px] items-center rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
              >
                {editingQuestionId !== null ? 'Save New Version' : 'Save Question'}
              </button>
            </div>

            {qPreview !== null && (
              <div className="space-y-3 rounded-md border border-border bg-bg p-4">
                <p className="text-[0.875rem] font-semibold text-primary">Rendered KaTeX Preview</p>
                {qPreview.stemRenderedHtml !== null && (
                  <div className="space-y-1">
                    <p className="text-[0.875rem] font-medium text-muted">Stem</p>
                    <MathContent
                      renderedHtml={qPreview.stemRenderedHtml}
                      fallbackText={qStemMarkdown}
                      className="text-[1rem] text-text"
                    />
                  </div>
                )}
                {qPreview.options.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[0.875rem] font-medium text-muted">Options</p>
                    <ul className="space-y-1">
                      {qOptions.map((opt) => {
                        const renderedOpt = qPreview.options.find(
                          (o) => o.optionIndex === opt.optionIndex,
                        );
                        return (
                          <li key={opt.optionIndex} className="text-[0.875rem] text-text">
                            <span className="font-semibold">{opt.label}. </span>
                            <MathContent
                              inline
                              renderedHtml={renderedOpt?.bodyRenderedHtml}
                              fallbackText={opt.bodyMarkdown}
                            />
                            {opt.isCorrect ? ' ✓' : ''}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                {qPreview.rationaleHtml !== null && (
                  <div className="space-y-1">
                    <p className="text-[0.875rem] font-medium text-muted">Explanation</p>
                    <MathContent
                      renderedHtml={qPreview.rationaleHtml}
                      fallbackText={qRationaleMarkdown}
                      className="text-[0.875rem] text-text"
                    />
                  </div>
                )}
              </div>
            )}
          </form>

          <form
            onSubmit={(e) => void handleBulkImportSubmit(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1.25rem] font-semibold text-text">Bulk JSON Import</h2>
              <button
                type="button"
                onClick={() =>
                  setBulkJsonText(
                    JSON.stringify(
                      {
                        questions: [
                          {
                            moduleCode: availableQuestionModules[0]?.code ?? 'MOD_1',
                            stemMarkdown: 'Evaluate $\\sum_{i=1}^{3} i$.',
                            provenanceNote: 'Original SME batch',
                            licenceStatus: 'ORIGINAL_OWNED',
                            options: [
                              { optionIndex: 0, label: 'A', bodyMarkdown: '$6$', isCorrect: true },
                              { optionIndex: 1, label: 'B', bodyMarkdown: '$5$', isCorrect: false },
                            ],
                            explanation: {
                              rationaleMarkdown: '$1 + 2 + 3 = 6$.',
                              amharicConceptNotes: null,
                            },
                          },
                        ],
                      },
                      null,
                      2,
                    ),
                  )
                }
                className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface-alt px-3 text-[0.875rem] font-semibold text-text hover:bg-surface"
              >
                Load Sample JSON
              </button>
            </div>
            <p className="text-[0.875rem] text-muted">
              Import up to 200 questions atomically for the selected discipline. Each item may use{' '}
              <code>moduleCode</code> or <code>blueprintModuleId</code>; KaTeX math is pre-rendered
              on import.
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Target Blueprint (optional)</span>
                <select
                  value={bulkBlueprintId}
                  onChange={(e) => setBulkBlueprintId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="">Latest discipline modules</option>
                  {questionDisciplineBlueprints.map((bp) => (
                    <option key={bp.id} value={bp.id}>
                      v{bp.versionNumber} — {bp.sourceRef} ({bp.reviewStatus})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Upload JSON File (optional)</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleBulkJsonFileSelected(e)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg p-2 text-[0.875rem] text-text"
                />
              </label>
            </div>

            <label className="block space-y-1 text-[0.875rem]">
              <span className="font-medium text-text">Questions JSON Payload</span>
              <textarea
                rows={6}
                value={bulkJsonText}
                onChange={(e) => setBulkJsonText(e.target.value)}
                placeholder='{ "questions": [ ... ] }'
                className="ep-input w-full bg-bg p-3 text-[1rem] text-text"
              />
            </label>

            <label className="inline-flex min-h-[48px] items-center gap-2 text-[0.875rem] font-medium text-text">
              <input
                type="checkbox"
                checked={bulkPublishNow}
                onChange={(e) => setBulkPublishNow(e.target.checked)}
                className="h-5 w-5"
              />
              <span>Publish imported items immediately (requires verified licenceStatus)</span>
            </label>

            <div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
              >
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Import Questions</span>
              </button>
            </div>
          </form>

          <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1.25rem] font-semibold text-text">
                Question Bank ({filteredAdminQuestions.length})
              </h2>
              <div className="flex gap-2">
                {(['ALL', 'DRAFT', 'PUBLISHED'] as const).map((statusOpt) => (
                  <button
                    key={statusOpt}
                    type="button"
                    onClick={() => setQStatusFilter(statusOpt)}
                    className={`min-h-[48px] rounded-md border px-3 text-[0.875rem] font-semibold ${
                      qStatusFilter === statusOpt
                        ? 'border-primary bg-primary text-on-primary'
                        : 'border-border bg-surface-alt text-text'
                    }`}
                  >
                    {statusOpt}
                  </button>
                ))}
              </div>
            </div>

            {filteredAdminQuestions.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No questions match the current filter.</p>
            ) : (
              <ul className="space-y-3">
                {filteredAdminQuestions.map((q) => (
                  <li
                    key={q.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border bg-surface-alt p-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[0.875rem] text-muted">
                        <span className="font-semibold text-text">v{q.versionNumber}</span>
                        <span>· {q.reviewStatus}</span>
                        <span>· {q.licenceStatus}</span>
                      </div>
                      <MathContent
                        renderedHtml={q.stemRenderedHtml}
                        fallbackText={q.stemMarkdown}
                        className="text-[0.9375rem] text-text"
                      />
                      <p className="text-[0.875rem] text-muted">Source: {q.provenanceNote}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => loadQuestionIntoEditor(q)}
                        className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-bg"
                      >
                        Edit
                      </button>
                      {q.reviewStatus !== 'PUBLISHED' && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePublishQuestion(q.id)}
                          className="inline-flex min-h-[48px] items-center rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
                        >
                          Publish
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === 'mocks' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleSaveMock(e)}
            className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1.25rem] font-semibold text-text">
                {editingMockId !== null ? 'Edit Mock Exam' : 'Create Mock Exam'}
              </h2>
              {editingMockId !== null && (
                <button
                  type="button"
                  onClick={resetMockForm}
                  className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface-alt px-3 text-[0.875rem] font-semibold text-text hover:bg-surface"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Discipline</span>
                <select
                  required
                  disabled={editingMockId !== null}
                  value={mockDisciplineId}
                  onChange={(e) => {
                    setMockDisciplineId(e.target.value);
                    setMockBlueprintId('');
                    setMockSelectedQuestionIds([]);
                  }}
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
                <span className="font-medium text-text">Blueprint</span>
                <select
                  required
                  value={mockBlueprintId}
                  onChange={(e) => setMockBlueprintId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="">Select blueprint...</option>
                  {mockDisciplineBlueprints.map((bp) => (
                    <option key={bp.id} value={bp.id}>
                      v{bp.versionNumber} — {bp.sourceRef} ({bp.reviewStatus})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Mock Title</span>
                <input
                  type="text"
                  required
                  value={mockTitle}
                  onChange={(e) => setMockTitle(e.target.value)}
                  placeholder="2025 Economics Exit Exam"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Exam Year (Optional)</span>
                <input
                  type="number"
                  min={2020}
                  max={2035}
                  value={mockExamYear}
                  onChange={(e) => setMockExamYear(e.target.value)}
                  placeholder="2025"
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>

              <label className="block space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Duration (Minutes)</span>
                <input
                  type="number"
                  required
                  min={5}
                  max={480}
                  value={mockDurationMinutes}
                  onChange={(e) => setMockDurationMinutes(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="inline-flex min-h-[48px] items-center gap-2 text-[0.875rem] font-medium text-text">
                <input
                  type="checkbox"
                  checked={mockFreeEligible}
                  onChange={(e) => setMockFreeEligible(e.target.checked)}
                  className="h-5 w-5"
                />
                <span>Free-trial eligible (timed mock + full mock practice)</span>
              </label>

              {editingMockId === null && (
                <label className="inline-flex min-h-[48px] items-center gap-2 text-[0.875rem] font-medium text-text">
                  <input
                    type="checkbox"
                    checked={mockPublishNow}
                    onChange={(e) => setMockPublishNow(e.target.checked)}
                    className="h-5 w-5"
                  />
                  <span>Publish immediately (requires all selected questions published)</span>
                </label>
              )}
            </div>

            <div className="space-y-2 rounded-md border border-border bg-surface-alt p-4">
              <p className="text-[0.875rem] font-semibold text-text">
                Select &amp; Order Questions ({mockSelectedQuestionIds.length} selected)
              </p>

              {mockSelectedQuestionIds.length > 0 && (
                <ul className="space-y-1 pb-2">
                  {mockSelectedQuestionIds.map((qId, idx) => {
                    const q = mockDisciplineQuestions.find((item) => item.id === qId);
                    return (
                      <li
                        key={qId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-surface px-3 py-2 text-[0.875rem]"
                      >
                        <span className="min-w-0 flex-1 truncate text-text">
                          {idx + 1}. {q?.stemMarkdown ?? qId} ({q?.reviewStatus ?? 'UNKNOWN'})
                        </span>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            aria-label="Move up"
                            disabled={idx === 0}
                            onClick={() => moveMockQuestionId(idx, -1)}
                            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded border border-border bg-bg text-text disabled:opacity-40"
                          >
                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label="Move down"
                            disabled={idx === mockSelectedQuestionIds.length - 1}
                            onClick={() => moveMockQuestionId(idx, 1)}
                            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded border border-border bg-bg text-text disabled:opacity-40"
                          >
                            <ArrowDown className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {mockDisciplineQuestions.length === 0 ? (
                <p className="text-[0.875rem] text-muted">
                  No questions found for this discipline yet. Create or import questions first.
                </p>
              ) : (
                <ul className="max-h-64 space-y-1 overflow-y-auto">
                  {mockDisciplineQuestions.map((q) => {
                    const checked = mockSelectedQuestionIds.includes(q.id);
                    return (
                      <li key={q.id}>
                        <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded border border-border bg-bg px-3 py-2 text-[0.875rem]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMockQuestionId(q.id)}
                            className="h-5 w-5 shrink-0"
                          />
                          <span className="min-w-0 flex-1 truncate text-text">
                            {q.stemMarkdown}
                          </span>
                          <span className="shrink-0 text-muted">
                            {q.reviewStatus} · {q.licenceStatus}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[48px] items-center rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
            >
              {editingMockId !== null ? 'Save Mock Changes' : 'Create Mock Exam'}
            </button>
          </form>

          <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h2 className="text-[1.25rem] font-semibold text-text">
              Publish to Offline Packs (Dorm Mode)
            </h2>
            <p className="text-[0.875rem] text-muted">
              Build an updated encrypted offline pack containing all published verified questions
              and published mock exams for a discipline.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[220px] flex-1 space-y-1 text-[0.875rem]">
                <span className="font-medium text-text">Discipline</span>
                <select
                  value={packBuildDisciplineId}
                  onChange={(e) => setPackBuildDisciplineId(e.target.value)}
                  className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
                >
                  <option value="">Select discipline...</option>
                  {disciplines.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleRebuildOfflinePack()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-surface disabled:opacity-60"
              >
                <PackageCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Rebuild Offline Pack</span>
              </button>
            </div>
          </section>

          <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
            <h2 className="text-[1.25rem] font-semibold text-text">
              Existing Mock Exams ({mocks.length})
            </h2>
            {mocks.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No mock exams created yet.</p>
            ) : (
              <ul className="space-y-3">
                {mocks.map((m) => (
                  <li
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-alt p-4"
                  >
                    <div>
                      <p className="text-[1rem] font-semibold text-text">
                        {m.title} ({m.disciplineCode})
                      </p>
                      <p className="text-[0.875rem] text-muted">
                        Status: {m.reviewStatus}
                        {m.examYear !== null && m.examYear !== undefined
                          ? ` · ${m.examYear}`
                          : ''}{' '}
                        · {m.questionCount} questions · {m.durationMinutes} min · Blueprint v
                        {m.blueprintVersion} ·{' '}
                        {m.isFreeEligible ? 'Free-tier eligible' : 'Paid Season Pass'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => loadMockIntoEditor(m)}
                        className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-bg"
                      >
                        Edit
                      </button>
                      {m.reviewStatus !== 'PUBLISHED' && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handlePublishMock(m.id)}
                          className="inline-flex min-h-[48px] items-center rounded-md bg-primary px-4 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
                        >
                          Publish
                        </button>
                      )}
                    </div>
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
                  placeholder="EAES_JUNE"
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
                  placeholder="National Exit Exam"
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
                  placeholder="SEASON_PASS_GLOBAL"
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
                  placeholder="National Exit Exam Season Pass"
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
                <span className="font-medium text-text">Price (ETB, e.g. 99.00)</span>
                <input
                  type="text"
                  required
                  value={priceAmountEtb}
                  onChange={(e) => setPriceAmountEtb(e.target.value)}
                  placeholder="99.00"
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
