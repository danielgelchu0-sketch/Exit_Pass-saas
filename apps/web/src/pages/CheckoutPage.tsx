import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Loader2,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import { formatEtb } from '@exit-pass/shared';
import {
  ClientRequestError,
  getOrCreateDeviceFingerprint,
  getPlatformLabel,
  isPaymentNotLiveError,
  PAYMENT_NOT_LIVE_MESSAGE,
  PAYMENT_NOT_LIVE_TITLE,
  type CatalogProductItem,
  type ExamSittingItem,
  type ExitPassApiClient,
  type MyOrderItem,
} from '../lib/api-client.ts';
import {
  createClientIdempotencyKey,
  formatSittingValidityLabel,
  saveStoredCheckoutOrder,
} from '../lib/checkout-helpers.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';
import { ManualPaymentPanel } from '../components/ManualPaymentPanel';

export interface CheckoutPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly isAuthenticated: boolean;
  readonly disciplineId: string | null;
  readonly hasActivePass: boolean;
  readonly lockedExamTitle?: string | null | undefined;
  readonly withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  readonly onCheckoutAuthenticated?:
    ((accessToken: string, disciplineId: string | null) => void) | undefined;
  readonly onOrderStarted: (orderId: string) => void;
  readonly onBackHome: () => void;
}

export function CheckoutPage(props: CheckoutPageProps): React.JSX.Element {
  const [products, setProducts] = useState<readonly CatalogProductItem[]>([]);
  const [sittings, setSittings] = useState<readonly ExamSittingItem[]>([]);
  const [pendingOrder, setPendingOrder] = useState<MyOrderItem | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const lockedExamTitle = props.lockedExamTitle ?? null;
  const lockedExamNotice =
    lockedExamTitle === null ? null : (
      <section
        role="status"
        className="rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-4"
      >
        <p className="text-[0.75rem] font-bold uppercase tracking-wide text-primary">
          Exam selected
        </p>
        <p className="mt-1 text-[1rem] font-semibold text-text">{lockedExamTitle}</p>
        <p className="mt-1 text-[0.875rem] text-muted">
          This exam opens with Full Access. Pay once to unlock this exam and every other exam in
          your department.
        </p>
      </section>
    );
  const [availableExamCount, setAvailableExamCount] = useState<number | null>(null);
  const [availableExamTitles, setAvailableExamTitles] = useState<readonly string[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paymentNotLive, setPaymentNotLive] = useState<boolean>(false);
  const [authEmail, setAuthEmail] = useState<string>('');
  const [authPassword, setAuthPassword] = useState<string>('');
  const [authEmailError, setAuthEmailError] = useState<string | null>(null);
  const [authPasswordError, setAuthPasswordError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const idempotencyKeyByProductRef = useRef<Map<string, string>>(new Map());
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  const loadCatalog = useCallback(async (): Promise<void> => {
    if (!props.isAuthenticated) {
      setAvailableExamCount(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    setAvailableExamCount(null);
    try {
      const [catalogRes, ordersRes, mocksRes] = await Promise.all([
        props.apiClient.listProducts(props.disciplineId ?? undefined),
        props.withTokenRefresh((token) => props.apiClient.listMyOrders(token, { limit: 5 })),
        props.withTokenRefresh((token) =>
          props.apiClient.listMocks(token, props.disciplineId ?? undefined),
        ),
      ]);

      const seasonPasses = catalogRes.products.filter(
        (product) => product.type === 'SEASON_PASS' && product.isActive,
      );
      setAvailableExamCount(mocksRes.mocks.length);
      setAvailableExamTitles(mocksRes.mocks.map((mock) => mock.title));
      setProducts(seasonPasses);
      setSittings(catalogRes.sittings);
      setSelectedProductId((prev) => {
        if (prev !== null && seasonPasses.some((p) => p.id === prev)) {
          return prev;
        }
        const preferred =
          seasonPasses.find((p) => p.disciplineId === props.disciplineId) ?? seasonPasses[0];
        return preferred?.id ?? null;
      });

      const latestPending = ordersRes.orders.find((order) => order.status === 'PENDING') ?? null;
      setPendingOrder(latestPending);
    } catch (err: unknown) {
      setAvailableExamCount(null);
      setAvailableExamTitles([]);
      if (err instanceof ClientRequestError) {
        setLoadError(err.userMessage);
      } else {
        setLoadError('Connection is slow. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [props]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const sittingById = useMemo(
    () => new Map(sittings.map((sitting) => [sitting.id, sitting])),
    [sittings],
  );

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? products[0] ?? null,
    [products, selectedProductId],
  );

  const selectedSitting =
    selectedProduct !== null ? (sittingById.get(selectedProduct.examSittingId) ?? null) : null;

  const handlePayNow = async (): Promise<void> => {
    if (
      selectedProduct === null ||
      submitting ||
      availableExamCount === null ||
      availableExamCount === 0
    )
      return;
    setPaymentNotLive(false);
    setSubmitting(true);
    setSubmitError(null);

    try {
      let idempotencyKey = idempotencyKeyByProductRef.current.get(selectedProduct.id);
      if (idempotencyKey === undefined) {
        idempotencyKey = createClientIdempotencyKey();
        idempotencyKeyByProductRef.current.set(selectedProduct.id, idempotencyKey);
      }

      const order = await props.withTokenRefresh((token) =>
        props.apiClient.createOrder(token, {
          productId: selectedProduct.id,
          quantity: 1,
          idempotencyKey,
        }),
      );

      saveStoredCheckoutOrder({ orderId: order.orderId, txRef: null });

      const origin =
        typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
      const returnUrl = `${origin}/checkout/status?orderId=${encodeURIComponent(order.orderId)}`;

      const checkout = await props.withTokenRefresh((token) =>
        props.apiClient.initializeChapaPayment(token, {
          orderId: order.orderId,
          returnUrl,
        }),
      );

      saveStoredCheckoutOrder({ orderId: order.orderId, txRef: checkout.txRef });
      idempotencyKeyByProductRef.current.delete(selectedProduct.id);

      if (typeof window !== 'undefined') {
        window.location.assign(checkout.checkoutUrl);
      }
    } catch (err: unknown) {
      if (isPaymentNotLiveError(err)) {
        setPaymentNotLive(true);
        setSubmitError(null);
      } else if (err instanceof ClientRequestError) {
        setSubmitError(err.userMessage);
      } else {
        setSubmitError('Connection is slow. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const validateCheckoutEmail = (raw: string): string | null => {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed.length === 0) return 'Enter your email address.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      return 'Enter a valid email address (for example, yourname@gmail.com).';
    }
    return null;
  };

  const validateCheckoutPassword = (raw: string): string | null => {
    if (raw.length === 0) return 'Enter your password.';
    return null;
  };

  const handleCheckoutLogin = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (authSubmitting) return;

    const eErr = validateCheckoutEmail(authEmail);
    const pwErr = validateCheckoutPassword(authPassword);
    if (eErr !== null || pwErr !== null) {
      setAuthEmailError(eErr);
      setAuthPasswordError(pwErr);
      return;
    }

    const canonicalEmail = authEmail.trim().toLowerCase();

    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const result = await props.apiClient.loginWithPassword({
        email: canonicalEmail,
        password: authPassword,
        deviceFingerprint: getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
        checkoutOnly: true,
      });
      props.onCheckoutAuthenticated?.(result.accessToken, result.user.disciplineId);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError && (err.status === 401 || err.status === 403)) {
        setAuthError('Email or password is incorrect.');
      } else if (err instanceof ClientRequestError && err.status === 429) {
        setAuthError(err.userMessage);
      } else {
        setAuthError('Connection is slow. Please try again.');
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  if (!props.isAuthenticated) {
    const canSubmitCheckoutAuth =
      validateCheckoutEmail(authEmail) === null && validateCheckoutPassword(authPassword) === null;

    return (
      <div className="mx-auto w-full max-w-[480px] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Unlock Full Access</h1>
            <p className="mt-1 text-[1rem] text-muted">
              Sign in to unlock available past-year exit exam questions and model exams from
              different Ethiopian universities, with answers and explanations in Practice Mode.
              Timed mocks help you practice answering within the exam time limit. Exit_Pass supports
              students across 98 departments; available exams vary by department.
            </p>
          </div>
          <button type="button" onClick={props.onBackHome} className="ep-btn-secondary">
            <ArrowLeft
              className="h-5 w-5 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Back</span>
          </button>
        </div>

        {lockedExamNotice}

        <section className="ep-card">
          <form onSubmit={(e) => void handleCheckoutLogin(e)} className="space-y-4" noValidate>
            <p className="text-[0.875rem] text-muted">
              Paying here unlocks Full Access on your phone without signing out your app. Fields
              marked <span className="font-semibold text-danger">*</span> are required.
            </p>

            {authError !== null && (
              <div
                role="alert"
                className="rounded-lg border border-danger bg-[var(--ep-color-danger-bg)] p-4 text-[0.9375rem] text-danger"
              >
                {authError}
              </div>
            )}

            <div>
              <label
                htmlFor="checkout-email"
                className="block text-[0.9375rem] font-semibold text-text"
              >
                Email Address <span className="text-danger">*</span>
              </label>
              <input
                id="checkout-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                aria-invalid={authEmailError !== null}
                aria-describedby={authEmailError !== null ? 'checkout-email-error' : undefined}
                value={authEmail}
                onChange={(e) => {
                  setAuthEmail(e.target.value);
                  if (authEmailError !== null) {
                    setAuthEmailError(validateCheckoutEmail(e.target.value));
                  }
                }}
                onBlur={() => setAuthEmailError(validateCheckoutEmail(authEmail))}
                placeholder="yourname@gmail.com"
                disabled={authSubmitting}
                className={`ep-input mt-2 ${authEmailError !== null ? 'ep-input-error' : ''}`}
              />
              {authEmailError !== null && (
                <p
                  id="checkout-email-error"
                  className="mt-1.5 text-[0.875rem] font-medium text-danger"
                >
                  {authEmailError}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="checkout-password"
                className="block text-[0.9375rem] font-semibold text-text"
              >
                Password <span className="text-danger">*</span>
              </label>
              <input
                id="checkout-password"
                type="password"
                autoComplete="current-password"
                required
                aria-invalid={authPasswordError !== null}
                aria-describedby={
                  authPasswordError !== null ? 'checkout-password-error' : undefined
                }
                value={authPassword}
                onChange={(e) => {
                  setAuthPassword(e.target.value);
                  if (authPasswordError !== null) {
                    setAuthPasswordError(validateCheckoutPassword(e.target.value));
                  }
                }}
                onBlur={() => setAuthPasswordError(validateCheckoutPassword(authPassword))}
                disabled={authSubmitting}
                className={`ep-input mt-2 ${authPasswordError !== null ? 'ep-input-error' : ''}`}
              />
              {authPasswordError !== null && (
                <p
                  id="checkout-password-error"
                  className="mt-1.5 text-[0.875rem] font-medium text-danger"
                >
                  {authPasswordError}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="submit"
                disabled={authSubmitting || !canSubmitCheckoutAuth}
                className="ep-btn-primary w-full"
              >
                {authSubmitting && (
                  <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2} aria-hidden="true" />
                )}
                <span>{authSubmitting ? 'Signing in...' : 'Continue to Payment'}</span>
              </button>
              {!authSubmitting && !canSubmitCheckoutAuth && (
                <p className="text-[0.875rem] text-muted">
                  Enter your email address and password to continue.
                </p>
              )}
            </div>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Unlock Full Access</h1>
          <p className="mt-1 text-[1rem] text-muted">
            Practice real past-year exit exam questions and model exams from different Ethiopian
            universities. Timed mocks help you practice answering within the exam time limit.
            Exit_Pass supports students across 98 departments. Learn from answers and explanations,
            practice by topic, and study offline. Available exams vary by department.
          </p>
          {availableExamCount !== null && availableExamCount > 0 && (
            <p className="mt-2 text-[0.875rem] font-semibold text-text">
              Your department has {availableExamCount} practice{' '}
              {availableExamCount === 1 ? 'exam' : 'exams'} available.
            </p>
          )}
        </div>

        <button type="button" onClick={props.onBackHome} className="ep-btn-nav">
          <ArrowLeft
            className="h-5 w-5 shrink-0 text-primary"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Back to Home</span>
        </button>
      </div>

      {lockedExamNotice}

      {props.hasActivePass && (
        <section
          role="status"
          className="rounded-lg border border-success bg-[var(--ep-color-success-bg)] p-4 text-[0.875rem] text-text"
        >
          <p className="font-semibold text-success">Your Full Access is already active.</p>
          <p className="mt-1 text-muted">
            All exams and Practice Mode are unlocked on your account.
          </p>
        </section>
      )}

      {pendingOrder !== null && (
        <section
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-4"
        >
          <div>
            <h2 className="text-[1rem] font-semibold text-text">
              Your payment is waiting to finish
            </h2>
            <p className="mt-0.5 text-[0.875rem] text-muted">
              {pendingOrder.productName} — {formatEtb(pendingOrder.totalAmountMinor)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              saveStoredCheckoutOrder({
                orderId: pendingOrder.orderId,
                txRef: pendingOrder.txRef,
              });
              props.onOrderStarted(pendingOrder.orderId);
            }}
            className="ep-btn-primary px-4 text-[0.875rem]"
          >
            Check Payment Status
          </button>
        </section>
      )}

      {loading && (
        <div className="space-y-3 rounded-lg border border-border bg-surface p-5">
          <div className="h-6 w-48 rounded bg-surface-alt" />
          <div className="h-20 rounded bg-surface-alt" />
          <div className="h-12 rounded bg-surface-alt" />
        </div>
      )}

      {!loading && loadError !== null && (
        <div
          role="alert"
          className="space-y-3 rounded-lg border border-danger bg-[var(--ep-color-danger-bg)] p-5 text-[0.875rem] text-danger"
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

      {!loading && loadError === null && selectedProduct === null && availableExamCount !== 0 && (
        <div className="rounded-lg border border-border bg-surface p-5 text-[1rem] text-muted">
          Full Access payment is not ready right now. Please message @{telegramHandle} on Telegram
          for help.
        </div>
      )}

      {!loading && loadError === null && availableExamCount === 0 && (
        <section
          role="status"
          className="space-y-3 rounded-lg border border-warning bg-[var(--ep-color-warning-bg)] p-5 text-text"
        >
          <h2 className="text-[1.125rem] font-semibold">No practice exams are available yet</h2>
          <p className="text-[0.9375rem]">
            Your department does not have any practice exams right now. Full Access is not available
            until exams are added. Please check back later.
          </p>
          <button type="button" onClick={props.onBackHome} className="ep-btn-secondary">
            <ArrowLeft className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
            <span>Back to Home</span>
          </button>
        </section>
      )}

      {!loading &&
        loadError === null &&
        availableExamCount !== null &&
        availableExamCount > 0 &&
        selectedProduct !== null && (
          <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
            {products.length > 1 && (
              <div className="mb-5 space-y-2">
                <p className="text-[0.875rem] font-semibold text-text">Choose your pass</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {products.map((product) => {
                    const isSelected = product.id === selectedProduct.id;

                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => {
                          setSelectedProductId(product.id);
                          setSubmitError(null);
                        }}
                        className={`min-h-[48px] rounded-md border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                          isSelected
                            ? 'border-primary bg-[var(--ep-color-info-bg)]'
                            : 'border-border bg-surface-alt hover:bg-surface'
                        }`}
                      >
                        <div className="text-[0.875rem] font-semibold text-text">
                          {product.name}
                        </div>
                        <div className="mt-0.5 text-[0.875rem] font-bold text-primary">
                          {formatEtb(product.price.amountMinor)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
              <div>
                <h2 className="text-[1.25rem] font-semibold text-text">{selectedProduct.name}</h2>
                {selectedSitting !== null && (
                  <p className="mt-1 text-[0.875rem] text-muted">{selectedSitting.label}</p>
                )}
              </div>

              <div className="text-[1.5rem] font-bold text-primary">
                {formatEtb(selectedProduct.price.amountMinor)}
                <p className="mt-0.5 text-[0.75rem] font-medium text-muted">
                  One-time payment. No monthly fees.
                </p>
              </div>
            </div>

            {selectedSitting !== null && (
              <div className="mt-4 rounded-md border border-primary bg-[var(--ep-color-info-bg)] p-3.5">
                <p className="text-[0.875rem] font-semibold text-text">Access period</p>
                <p className="mt-1 text-[0.9375rem] text-text">
                  {formatSittingValidityLabel(selectedSitting.passValidFrom)} –{' '}
                  {formatSittingValidityLabel(selectedSitting.passValidUntil)} (EAT)
                </p>
                <p className="mt-1 text-[0.8125rem] text-muted">
                  Your pass works during these dates. It does not renew automatically.
                </p>
              </div>
            )}

            {availableExamTitles.length > 0 && (
              <section
                aria-labelledby="available-exams-heading"
                className="mt-4 rounded-md border border-border bg-surface-alt p-3.5"
              >
                <h3
                  id="available-exams-heading"
                  className="text-[0.9375rem] font-semibold text-text"
                >
                  Available for your department ({availableExamTitles.length})
                </h3>
                <ul className="mt-2 list-inside list-disc space-y-1 text-[0.875rem] text-text">
                  {availableExamTitles.slice(0, 3).map((title, index) => (
                    <li key={`${title}-${index}`}>{title}</li>
                  ))}
                </ul>
                {availableExamTitles.length > 3 && (
                  <details className="mt-2">
                    <summary className="min-h-[40px] cursor-pointer py-2 text-[0.875rem] font-semibold text-primary underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                      See {availableExamTitles.length - 3} more exam titles
                    </summary>
                    <ul className="list-inside list-disc space-y-1 pb-1 text-[0.875rem] text-text">
                      {availableExamTitles.slice(3).map((title, index) => (
                        <li key={`${title}-${index + 3}`}>{title}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            )}

            <ul className="mt-4 space-y-2 text-[0.875rem] leading-[1.5] text-text">
              <li className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Timed mock exams to practice within the exam time limit</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  Practice Mode with the correct answer and explanation after each question
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Past-year exit exam questions and university model exams</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Practice extra questions by topic</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Study offline without mobile data</span>
              </li>
            </ul>

            <div className="mt-4 rounded-md border border-border bg-surface-alt p-3.5 text-[0.875rem] text-text">
              <p className="font-semibold">How to pay:</p>
              <ol className="mt-1.5 space-y-1 text-muted">
                <li>1. Tap Pay below to open the payment page.</li>
                <li>2. Choose Telebirr, CBE Birr, or bank card and pay.</li>
                <li>
                  3. Return here after paying. Your exams will open when payment is confirmed.
                </li>
              </ol>
            </div>

            {paymentNotLive ? (
              <section
                role="status"
                aria-live="polite"
                className="mt-4 rounded-lg border border-primary bg-[var(--ep-color-info-bg)] p-4"
              >
                <h2 className="text-[1rem] font-semibold text-text">{PAYMENT_NOT_LIVE_TITLE}</h2>
                <p className="mt-1.5 text-[0.9375rem] leading-[1.5] text-text">
                  {PAYMENT_NOT_LIVE_MESSAGE}
                </p>
                <p className="mt-2 text-[0.875rem] text-muted">
                  No payment was taken. Please check back soon.
                </p>
              </section>
            ) : (
              submitError !== null && (
                <div
                  role="alert"
                  className="mt-4 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] text-danger"
                >
                  {submitError}
                </div>
              )
            )}

            {!paymentNotLive && (
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                disabled={submitting || availableExamCount === null || availableExamCount === 0}
                onClick={() => void handlePayNow()}
                className="ep-btn-primary text-[1rem]"
              >
                {submitting ? (
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <CreditCard className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>
                  {submitting
                    ? 'Opening payment page...'
                    : `Pay ${formatEtb(selectedProduct.price.amountMinor)}`}
                </span>
              </button>

              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ep-btn-secondary text-[0.875rem]"
              >
                <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Contact Support on Telegram (@{telegramHandle})</span>
              </a>
            </div>
            )}
          </section>
        )}
      <ManualPaymentPanel withTokenRefresh={props.withTokenRefresh} disciplineId={props.disciplineId ?? undefined} examCount={availableExamCount ?? undefined} />
    </div>
  );
}
