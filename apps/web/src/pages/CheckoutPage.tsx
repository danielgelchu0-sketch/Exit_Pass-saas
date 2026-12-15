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
  type CatalogProductItem,
  type ExamSittingItem,
  type ExitPassApiClient,
  type MyOrderItem,
} from '../lib/api-client.ts';
import { createClientIdempotencyKey, saveStoredCheckoutOrder } from '../lib/checkout-helpers.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';

export interface CheckoutPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly isAuthenticated: boolean;
  readonly disciplineId: string | null;
  readonly hasActivePass: boolean;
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
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [authPhone, setAuthPhone] = useState<string>('');
  const [authPassword, setAuthPassword] = useState<string>('');
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const idempotencyKeyByProductRef = useRef<Map<string, string>>(new Map());
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  const loadCatalog = useCallback(async (): Promise<void> => {
    if (!props.isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [catalogRes, ordersRes] = await Promise.all([
        props.apiClient.listProducts(props.disciplineId ?? undefined),
        props.withTokenRefresh((token) => props.apiClient.listMyOrders(token, { limit: 5 })),
      ]);

      const seasonPasses = catalogRes.products.filter(
        (product) => product.type === 'SEASON_PASS' && product.isActive,
      );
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
    if (selectedProduct === null || submitting) return;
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
      if (err instanceof ClientRequestError) {
        setSubmitError(err.userMessage);
      } else {
        setSubmitError('Connection is slow. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckoutLogin = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (authSubmitting) return;
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const result = await props.apiClient.loginWithPassword({
        phone: authPhone,
        password: authPassword,
        deviceFingerprint: getOrCreateDeviceFingerprint(),
        platformLabel: getPlatformLabel(),
        checkoutOnly: true,
      });
      props.onCheckoutAuthenticated?.(result.accessToken, result.user.disciplineId);
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setAuthError(err.userMessage);
      } else {
        setAuthError('Connection is slow. Please try again.');
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  if (!props.isAuthenticated) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Get Season Pass</h1>
            <p className="mt-1 text-[1rem] text-muted">
              Sign in with your Exit_Pass phone number and password to pay for your pass.
            </p>
          </div>
          <button type="button" onClick={props.onBackHome} className="ep-btn-nav">
            <ArrowLeft
              className="h-5 w-5 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Back</span>
          </button>
        </div>

        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
          <form onSubmit={(e) => void handleCheckoutLogin(e)} className="space-y-4">
            <p className="text-[0.875rem] text-muted">
              Paying here unlocks the Season Pass on your phone without signing out your app device.
            </p>

            {authError !== null && (
              <div
                role="alert"
                className="rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] text-danger"
              >
                {authError}
              </div>
            )}

            <div>
              <label
                htmlFor="checkout-phone"
                className="block text-[0.875rem] font-medium text-text"
              >
                Phone Number
              </label>
              <input
                id="checkout-phone"
                type="tel"
                required
                value={authPhone}
                onChange={(e) => setAuthPhone(e.target.value)}
                placeholder="0911234567"
                className="mt-1.5 min-h-[48px] w-full rounded-md border border-border bg-surface px-3.5 text-[1rem] text-text focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="checkout-password"
                className="block text-[0.875rem] font-medium text-text"
              >
                Password
              </label>
              <input
                id="checkout-password"
                type="password"
                required
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                className="mt-1.5 min-h-[48px] w-full rounded-md border border-border bg-surface px-3.5 text-[1rem] text-text focus:border-primary focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={authSubmitting}
              className="ep-btn-primary w-full text-[1rem]"
            >
              {authSubmitting ? 'Signing in...' : 'Continue to Payment'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Get Season Pass</h1>
          <p className="mt-1 text-[1rem] text-muted">
            Unlock all exams, Practice Mode, and offline study.
          </p>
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

      {props.hasActivePass && (
        <section
          role="status"
          className="rounded-lg border border-success bg-[var(--ep-color-success-bg)] p-4 text-[0.875rem] text-text"
        >
          <p className="font-semibold text-success">Your Season Pass is already active.</p>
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
              You have a payment waiting for confirmation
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

      {!loading && loadError === null && selectedProduct === null && (
        <div className="rounded-lg border border-border bg-surface p-5 text-[1rem] text-muted">
          No Season Pass is available for checkout right now. Please message @{telegramHandle} on
          Telegram for help.
        </div>
      )}

      {!loading && loadError === null && selectedProduct !== null && (
        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
          {products.length > 1 && (
            <div className="mb-5 space-y-2">
              <p className="text-[0.875rem] font-semibold text-text">Choose your pass</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {products.map((product) => {
                  const isSelected = product.id === selectedProduct.id;
                  const handleCheckoutLogin = async (
                    event: React.FormEvent<HTMLFormElement>,
                  ): Promise<void> => {
                    event.preventDefault();
                    if (authSubmitting) return;
                    setAuthSubmitting(true);
                    setAuthError(null);
                    try {
                      const result = await props.apiClient.loginWithPassword({
                        phone: authPhone,
                        password: authPassword,
                        deviceFingerprint: getOrCreateDeviceFingerprint(),
                        platformLabel: getPlatformLabel(),
                        checkoutOnly: true,
                      });
                      props.onCheckoutAuthenticated?.(result.accessToken, result.user.disciplineId);
                    } catch (err: unknown) {
                      if (err instanceof ClientRequestError) {
                        setAuthError(err.userMessage);
                      } else {
                        setAuthError('Connection is slow. Please try again.');
                      }
                    } finally {
                      setAuthSubmitting(false);
                    }
                  };

                  if (!props.isAuthenticated) {
                    return (
                      <div className="space-y-6">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">
                              Get Season Pass
                            </h1>
                            <p className="mt-1 text-[1rem] text-muted">
                              Sign in with your Exit_Pass phone number and password to pay for your
                              pass.
                            </p>
                          </div>
                          <button type="button" onClick={props.onBackHome} className="ep-btn-nav">
                            <ArrowLeft
                              className="h-5 w-5 shrink-0 text-primary"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>Back</span>
                          </button>
                        </div>

                        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
                          <form onSubmit={(e) => void handleCheckoutLogin(e)} className="space-y-4">
                            <p className="text-[0.875rem] text-muted">
                              Paying here unlocks the Season Pass on your phone without signing out
                              your app device.
                            </p>

                            {authError !== null && (
                              <div
                                role="alert"
                                className="rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] text-danger"
                              >
                                {authError}
                              </div>
                            )}

                            <div>
                              <label
                                htmlFor="checkout-phone"
                                className="block text-[0.875rem] font-medium text-text"
                              >
                                Phone Number
                              </label>
                              <input
                                id="checkout-phone"
                                type="tel"
                                required
                                value={authPhone}
                                onChange={(e) => setAuthPhone(e.target.value)}
                                placeholder="0911234567"
                                className="mt-1.5 min-h-[48px] w-full rounded-md border border-border bg-surface px-3.5 text-[1rem] text-text focus:border-primary focus:outline-none"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="checkout-password"
                                className="block text-[0.875rem] font-medium text-text"
                              >
                                Password
                              </label>
                              <input
                                id="checkout-password"
                                type="password"
                                required
                                value={authPassword}
                                onChange={(e) => setAuthPassword(e.target.value)}
                                className="mt-1.5 min-h-[48px] w-full rounded-md border border-border bg-surface px-3.5 text-[1rem] text-text focus:border-primary focus:outline-none"
                              />
                            </div>

                            <button
                              type="submit"
                              disabled={authSubmitting}
                              className="ep-btn-primary w-full text-[1rem]"
                            >
                              {authSubmitting ? 'Signing in...' : 'Continue to Payment'}
                            </button>
                          </form>
                        </section>
                      </div>
                    );
                  }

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
                      <div className="text-[0.875rem] font-semibold text-text">{product.name}</div>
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
            </div>
          </div>

          <ul className="mt-4 space-y-2 text-[0.875rem] leading-[1.5] text-text">
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>All timed exams for your department</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Practice Mode with instant answers</span>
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

          <p className="mt-4 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem] text-muted">
            Pay safely with Telebirr, CBE Birr, or bank card via Chapa.
          </p>

          {submitError !== null && (
            <div
              role="alert"
              className="mt-4 rounded-md border border-danger bg-[var(--ep-color-danger-bg)] p-3 text-[0.875rem] text-danger"
            >
              {submitError}
            </div>
          )}

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              disabled={submitting}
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
                  ? 'Opening Chapa Checkout...'
                  : `Pay ${formatEtb(selectedProduct.price.amountMinor)} with Chapa`}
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
        </section>
      )}
    </div>
  );
}
