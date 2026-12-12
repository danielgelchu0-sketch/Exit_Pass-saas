import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import { formatEtb } from '@exit-pass/shared';
import {
  ClientRequestError,
  type ExitPassApiClient,
  type OrderStatusDetail,
} from '../lib/api-client.ts';
import {
  copyTextToClipboard,
  formatPaymentReference,
  getCheckoutStatusViewModel,
  loadStoredCheckoutOrder,
  resolveCheckoutOrderId,
  saveStoredCheckoutOrder,
} from '../lib/checkout-helpers.ts';
import { getTelegramHandle, getTelegramSupportUrl } from '../lib/support.ts';

const POLL_INTERVAL_MS = 3000;

export interface CheckoutStatusPageProps {
  readonly apiClient: ExitPassApiClient;
  readonly initialOrderId?: string | null | undefined;
  readonly withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  readonly onPassActivated: () => void;
  readonly onRetryCheckout: () => void;
  readonly onBackHome: () => void;
}

export function CheckoutStatusPage(props: CheckoutStatusPageProps): React.JSX.Element {
  const [orderId, setOrderId] = useState<string | null>(() => {
    if (props.initialOrderId !== undefined && props.initialOrderId !== null) {
      return props.initialOrderId;
    }
    const search = typeof window !== 'undefined' ? window.location.search : '';
    return resolveCheckoutOrderId(search, loadStoredCheckoutOrder());
  });
  const [order, setOrder] = useState<OrderStatusDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const activatedNotifiedRef = useRef<boolean>(false);
  const telegramHandle = getTelegramHandle();
  const telegramUrl = getTelegramSupportUrl();

  const fetchOrderStatus = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      let targetOrderId = orderId;
      if (targetOrderId === null) {
        const recent = await props.withTokenRefresh((token) =>
          props.apiClient.listMyOrders(token, { limit: 1 }),
        );
        targetOrderId = recent.orders[0]?.orderId ?? null;
        if (targetOrderId !== null) {
          setOrderId(targetOrderId);
        }
      }

      if (targetOrderId === null) {
        setOrder(null);
        return;
      }

      const detail = await props.withTokenRefresh((token) =>
        props.apiClient.getOrderStatus(token, targetOrderId),
      );
      setOrder(detail);
      saveStoredCheckoutOrder({
        orderId: detail.orderId,
        txRef: detail.txRef,
      });
    } catch (err: unknown) {
      if (err instanceof ClientRequestError) {
        setError(err.userMessage);
      } else {
        setError('Connection is slow. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [orderId, props]);

  useEffect(() => {
    void fetchOrderStatus();
  }, [fetchOrderStatus]);

  const viewModel = useMemo(() => getCheckoutStatusViewModel(order), [order]);

  useEffect(() => {
    if (viewModel.phase === 'active' && !activatedNotifiedRef.current) {
      activatedNotifiedRef.current = true;
      props.onPassActivated();
    }
  }, [props, viewModel.phase]);

  useEffect(() => {
    if (!viewModel.shouldPoll || orderId === null) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      void fetchOrderStatus();
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [fetchOrderStatus, orderId, viewModel.shouldPoll]);

  const storedFallback = loadStoredCheckoutOrder();
  const paymentReference = formatPaymentReference(order, storedFallback);

  const handleCopyReference = async (): Promise<void> => {
    if (paymentReference === null) return;
    const ok = await copyTextToClipboard(paymentReference);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 2500);
    }
  };

  if (!loading && orderId === null && order === null && error === null) {
    return (
      <div className="space-y-6">
        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
          <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">Payment Status</h1>
          <p className="mt-2 text-[1rem] text-muted">
            We could not find a recent payment on this device yet. If you just paid, open your
            latest receipt or start a Season Pass checkout.
          </p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              onClick={props.onRetryCheckout}
              className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              Get Season Pass
            </button>
            <a
              href={telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-primary hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Contact Support on Telegram (@{telegramHandle})</span>
            </a>
            <button
              type="button"
              onClick={props.onBackHome}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to Home</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  const cardTone =
    viewModel.phase === 'active'
      ? 'border-success bg-[var(--ep-color-success-bg)]'
      : viewModel.phase === 'failed' || viewModel.phase === 'needs_review'
        ? 'border-danger bg-[var(--ep-color-danger-bg)]'
        : viewModel.phase === 'expired' || viewModel.phase === 'inactive'
          ? 'border-warning bg-[var(--ep-color-warning-bg)]'
          : 'border-primary bg-[var(--ep-color-info-bg)]';

  return (
    <div className="space-y-6">
      <section aria-live="polite" className={`rounded-lg border p-5 sm:p-6 ${cardTone}`}>
        <div className="flex items-start gap-3">
          {viewModel.phase === 'active' ? (
            <CheckCircle2
              className="mt-0.5 h-6 w-6 shrink-0 text-success"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : viewModel.phase === 'failed' || viewModel.phase === 'needs_review' ? (
            <AlertCircle
              className="mt-0.5 h-6 w-6 shrink-0 text-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          ) : (
            <Clock
              className="mt-0.5 h-6 w-6 shrink-0 text-primary"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          )}

          <div className="min-w-0 flex-1">
            <h1 className="text-[1.5rem] font-bold leading-[1.3] text-text">
              {viewModel.headline}
            </h1>
            <p className="mt-1.5 text-[1rem] leading-[1.5] text-text">{viewModel.description}</p>
          </div>
        </div>

        {order !== null && (
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-border bg-surface p-3">
              <dt className="text-[0.875rem] font-medium text-muted">Season Pass</dt>
              <dd className="mt-1 text-[1rem] font-semibold text-text">{order.productName}</dd>
            </div>
            <div className="rounded-md border border-border bg-surface p-3">
              <dt className="text-[0.875rem] font-medium text-muted">Amount</dt>
              <dd className="mt-1 text-[1rem] font-semibold text-text">
                {formatEtb(order.totalAmountMinor)}
              </dd>
            </div>
          </dl>
        )}

        {error !== null && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-danger bg-surface p-3 text-[0.875rem] text-danger"
          >
            {error}
          </div>
        )}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {viewModel.phase === 'active' ? (
            <button
              type="button"
              onClick={props.onBackHome}
              className="inline-flex min-h-[48px] items-center justify-center rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              Start Studying
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void fetchOrderStatus()}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Refresh Status</span>
            </button>
          )}

          {(viewModel.phase === 'failed' || viewModel.phase === 'expired') && (
            <button
              type="button"
              onClick={props.onRetryCheckout}
              className="inline-flex min-h-[48px] items-center justify-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              Try Payment Again
            </button>
          )}

          {viewModel.phase !== 'active' && (
            <button
              type="button"
              onClick={props.onBackHome}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ArrowLeft className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to Home</span>
            </button>
          )}
        </div>
      </section>

      <section
        aria-labelledby="payment-support-heading"
        className="rounded-lg border border-border bg-surface p-5 sm:p-6"
      >
        <h2 id="payment-support-heading" className="text-[1.125rem] font-semibold text-text">
          Need help with this payment?
        </h2>
        <p className="mt-1 text-[0.875rem] leading-[1.5] text-muted">
          If your payment is still checking after 2 minutes, copy your Payment Reference and send it
          directly to our support team on Telegram.
        </p>

        {paymentReference !== null && (
          <div className="mt-4 flex flex-col gap-2 rounded-md border border-border bg-surface-alt p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-[0.75rem] font-medium text-muted">Payment Reference</div>
              <div className="break-all font-mono text-[0.875rem] font-semibold text-text">
                {paymentReference}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyReference()}
              className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-surface-alt focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                  <span>Copied Reference</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Copy Payment Reference</span>
                </>
              )}
            </button>
          </div>
        )}

        <div className="mt-4">
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md bg-primary px-5 text-[1rem] font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:w-auto"
          >
            <MessageCircle className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Contact Support on Telegram (@{telegramHandle})</span>
          </a>
        </div>
      </section>
    </div>
  );
}
