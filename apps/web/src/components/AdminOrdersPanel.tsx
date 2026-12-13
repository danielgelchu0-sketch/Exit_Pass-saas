import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search, ShieldCheck } from 'lucide-react';
import {
  ClientRequestError,
  type AdminOrderDetailResponse,
  type AdminOrderSummaryItem,
  type ExitPassApiClient,
  type OrderStatus,
} from '../lib/api-client.ts';
import { formatAddisWithGeez, formatAdminReverifyNotice, formatEtb } from '../lib/admin-helpers.ts';

export interface AdminOrdersPanelProps {
  readonly apiClient: ExitPassApiClient;
  readonly withTokenRefresh: <T>(fn: (accessToken: string) => Promise<T>) => Promise<T>;
  readonly onError: (message: string | null) => void;
  readonly onNotice: (message: string | null) => void;
}

const ORDER_STATUS_OPTIONS: ReadonlyArray<{
  readonly value: 'ALL' | OrderStatus;
  readonly label: string;
}> = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'PENDING', label: 'PENDING' },
  { value: 'PAID', label: 'PAID' },
  { value: 'DISPUTED', label: 'DISPUTED' },
  { value: 'FAILED', label: 'FAILED' },
  { value: 'EXPIRED', label: 'EXPIRED' },
  { value: 'REFUNDED', label: 'REFUNDED' },
];

function getOrderStatusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'PAID':
      return 'border-success bg-[var(--ep-color-success-bg)] text-success';
    case 'PENDING':
      return 'border-warning bg-[var(--ep-color-warning-bg)] text-warning';
    case 'DISPUTED':
    case 'FAILED':
    case 'REFUNDED':
      return 'border-danger bg-[var(--ep-color-danger-bg)] text-danger';
    case 'EXPIRED':
      return 'border-border bg-surface text-muted';
  }
}

/**
 * Single-operator Admin Orders Lookup, PaymentEvent Inspector, and Manual Chapa Re-Verify (`FR-023`).
 */
export function AdminOrdersPanel(props: AdminOrdersPanelProps): React.JSX.Element {
  const { apiClient, withTokenRefresh, onError, onNotice } = props;
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [orders, setOrders] = useState<readonly AdminOrderSummaryItem[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminOrderDetailResponse | null>(null);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [loadingDetail, setLoadingDetail] = useState<boolean>(false);
  const [reverifying, setReverifying] = useState<boolean>(false);

  const loadOrders = useCallback(
    async (queryValue: string, statusValue: 'ALL' | OrderStatus): Promise<void> => {
      setLoadingList(true);
      onError(null);
      try {
        const items = await withTokenRefresh((token) =>
          apiClient.adminListOrders(token, {
            ...(queryValue.trim().length > 0 ? { q: queryValue.trim() } : {}),
            ...(statusValue !== 'ALL' ? { status: statusValue } : {}),
            limit: 50,
          }),
        );
        setOrders(items);
      } catch (err: unknown) {
        onError(
          err instanceof ClientRequestError
            ? err.userMessage
            : 'Could not load student orders right now.',
        );
      } finally {
        setLoadingList(false);
      }
    },
    [apiClient, withTokenRefresh, onError],
  );

  const loadOrderDetail = useCallback(
    async (orderId: string): Promise<void> => {
      setSelectedOrderId(orderId);
      setLoadingDetail(true);
      onError(null);
      try {
        const loaded = await withTokenRefresh((token) =>
          apiClient.adminGetOrderDetail(token, orderId),
        );
        setDetail(loaded);
      } catch (err: unknown) {
        onError(
          err instanceof ClientRequestError
            ? err.userMessage
            : 'Could not load order details right now.',
        );
      } finally {
        setLoadingDetail(false);
      }
    },
    [apiClient, withTokenRefresh, onError],
  );

  useEffect(() => {
    void loadOrders('', 'ALL');
  }, [loadOrders]);

  async function handleSearchSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    onNotice(null);
    await loadOrders(searchQuery, statusFilter);
  }

  async function handleReverifyOrder(orderId: string): Promise<void> {
    setReverifying(true);
    onError(null);
    onNotice(null);
    try {
      const result = await withTokenRefresh((token) =>
        apiClient.adminReverifyOrder(token, orderId),
      );
      onNotice(formatAdminReverifyNotice(result));
      await Promise.all([loadOrders(searchQuery, statusFilter), loadOrderDetail(orderId)]);
    } catch (err: unknown) {
      onError(
        err instanceof ClientRequestError
          ? err.userMessage
          : 'Chapa verification could not be completed right now.',
      );
    } finally {
      setReverifying(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => void handleSearchSubmit(e)}
        className="space-y-4 rounded-lg border border-border bg-surface p-5 sm:p-6"
      >
        <div>
          <h2 className="text-[1.25rem] font-semibold text-text">
            Order Lookup &amp; Chapa Verification
          </h2>
          <p className="mt-1 text-[0.875rem] text-muted">
            Search by student phone (e.g. 0911234567 or +251911234567), Chapa tx_ref, or Order ID to
            inspect PaymentEvents and manually re-verify stuck payments.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
          <label className="block space-y-1 text-[0.875rem]">
            <span className="font-medium text-text">Phone, tx_ref, or Order ID</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="0911234567 or EXITPASS-..."
              maxLength={80}
              className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
            />
          </label>

          <label className="block space-y-1 text-[0.875rem]">
            <span className="font-medium text-text">Order Status</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | OrderStatus)}
              className="min-h-[48px] w-full rounded-md border border-border bg-bg px-3 text-[1rem] text-text"
            >
              {ORDER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={loadingList}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60 sm:w-auto"
            >
              <Search className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{loadingList ? 'Searching...' : 'Search Orders'}</span>
            </button>
          </div>
        </div>
      </form>

      <section className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[1.125rem] font-semibold text-text">
            Matching Orders ({orders.length})
          </h3>
          <button
            type="button"
            disabled={loadingList}
            onClick={() => void loadOrders(searchQuery, statusFilter)}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-md border border-border bg-surface-alt px-4 text-[0.875rem] font-semibold text-text hover:bg-bg disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${loadingList ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Reload</span>
          </button>
        </div>

        {orders.length === 0 ? (
          <p className="text-[0.875rem] text-muted">
            {loadingList ? 'Loading orders...' : 'No orders match the current filter.'}
          </p>
        ) : (
          <ul className="space-y-3">
            {orders.map((order) => {
              const isSelected = selectedOrderId === order.orderId;
              return (
                <li
                  key={order.orderId}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-md border p-4 ${
                    isSelected ? 'border-primary bg-bg' : 'border-border bg-surface-alt'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[0.75rem] font-semibold ${getOrderStatusBadgeClass(order.status)}`}
                      >
                        {order.status}
                      </span>
                      <span className="text-[0.9375rem] font-semibold text-text">
                        {formatEtb(order.totalAmountMinor)}
                      </span>
                      <span className="text-[0.875rem] text-muted">{order.productName}</span>
                    </div>
                    <p className="text-[0.875rem] text-text">
                      {order.customerDisplayName ?? 'Student'}{' '}
                      <span className="font-mono text-muted">
                        ({order.customerPhone ?? 'no phone'})
                      </span>
                    </p>
                    <p className="break-all font-mono text-[0.75rem] text-muted">
                      tx_ref: {order.latestTxRef ?? 'not initialized'} · Payment:{' '}
                      {order.latestPaymentStatus ?? 'NONE'} · Events: {order.eventCount} ·
                      Entitlement: {order.entitlementStatus ?? 'NONE'}
                    </p>
                    <p className="text-[0.75rem] text-muted">
                      Created: {formatAddisWithGeez(order.createdAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={loadingDetail && isSelected}
                      onClick={() => void loadOrderDetail(order.orderId)}
                      className="inline-flex min-h-[48px] items-center rounded-md border border-border bg-surface px-4 text-[0.875rem] font-semibold text-text hover:bg-bg disabled:opacity-60"
                    >
                      {loadingDetail && isSelected ? 'Loading...' : 'Inspect'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {detail !== null && (
        <section className="space-y-5 rounded-lg border border-border bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[1.125rem] font-semibold text-text">Order Inspection</h3>
                <span
                  className={`inline-flex items-center rounded border px-2 py-0.5 text-[0.75rem] font-semibold ${getOrderStatusBadgeClass(detail.order.status)}`}
                >
                  {detail.order.status}
                </span>
              </div>
              <p className="break-all font-mono text-[0.75rem] text-muted">
                Order ID: {detail.order.id}
              </p>
              <p className="text-[0.875rem] text-text">
                {detail.order.customerDisplayName ?? 'Student'} ·{' '}
                <span className="font-mono">{detail.order.customerPhone ?? 'no phone'}</span> ·{' '}
                {detail.order.productName} ({formatEtb(detail.order.totalAmountMinor)})
              </p>
              <p className="text-[0.75rem] text-muted">
                Created: {formatAddisWithGeez(detail.order.createdAt)}
                {detail.order.paidAt !== null
                  ? ` · Paid: ${formatAddisWithGeez(detail.order.paidAt)}`
                  : ` · Expires: ${formatAddisWithGeez(detail.order.expiresAt)}`}
              </p>
            </div>

            <button
              type="button"
              disabled={reverifying}
              onClick={() => void handleReverifyOrder(detail.order.id)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-md bg-primary px-5 text-[0.875rem] font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{reverifying ? 'Checking Chapa...' : 'Re-verify with Chapa'}</span>
            </button>
          </div>

          <div className="space-y-2">
            <h4 className="text-[1rem] font-semibold text-text">
              Payments ({detail.payments.length})
            </h4>
            {detail.payments.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No Chapa payment attempts recorded yet.</p>
            ) : (
              <ul className="space-y-2">
                {detail.payments.map((p) => (
                  <li
                    key={p.id}
                    className="space-y-1 rounded-md border border-border bg-surface-alt p-3 text-[0.875rem]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="break-all font-mono font-semibold text-text">{p.txRef}</span>
                      <span className="rounded border border-border bg-surface px-2 py-0.5 text-[0.75rem] font-semibold text-text">
                        {p.status}
                      </span>
                    </div>
                    <p className="text-[0.8125rem] text-muted">
                      Expected: {formatEtb(p.expectedAmountMinor)}
                      {p.verifiedAmountMinor !== null
                        ? ` · Verified: ${formatEtb(p.verifiedAmountMinor)}`
                        : ''}
                      {p.paymentChannel !== null ? ` · Channel: ${p.paymentChannel}` : ''}
                      {p.providerRef !== null ? ` · Provider Ref: ${p.providerRef}` : ''}
                    </p>
                    <p className="text-[0.75rem] text-muted">
                      Created: {formatAddisWithGeez(p.createdAt)}
                      {p.verifiedAt !== null
                        ? ` · Verified: ${formatAddisWithGeez(p.verifiedAt)}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <h4 className="text-[1rem] font-semibold text-text">
              Entitlements ({detail.entitlements.length})
            </h4>
            {detail.entitlements.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No Season Pass entitlement issued yet.</p>
            ) : (
              <ul className="space-y-2">
                {detail.entitlements.map((ent) => (
                  <li
                    key={ent.id}
                    className="rounded-md border border-border bg-surface-alt p-3 text-[0.875rem]"
                  >
                    <p className="font-semibold text-text">
                      {ent.examSittingLabel} ({ent.examSittingCode}) — {ent.status}
                    </p>
                    <p className="text-[0.75rem] text-muted">
                      Valid: {formatAddisWithGeez(ent.validFrom)} →{' '}
                      {formatAddisWithGeez(ent.validUntil)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <h4 className="text-[1rem] font-semibold text-text">
              PaymentEvents ({detail.paymentEvents.length})
            </h4>
            {detail.paymentEvents.length === 0 ? (
              <p className="text-[0.875rem] text-muted">No webhook or gateway events logged yet.</p>
            ) : (
              <ul className="space-y-3">
                {detail.paymentEvents.map((evt) => (
                  <li
                    key={evt.id}
                    className="space-y-2 rounded-md border border-border bg-surface-alt p-3 text-[0.8125rem]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-text">{evt.eventType}</span>
                      <span
                        className={`rounded border px-2 py-0.5 text-[0.75rem] font-semibold ${
                          evt.signatureValid
                            ? 'border-success bg-[var(--ep-color-success-bg)] text-success'
                            : 'border-danger bg-[var(--ep-color-danger-bg)] text-danger'
                        }`}
                      >
                        {evt.signatureValid ? 'Signature Valid' : 'Signature Invalid'}
                      </span>
                    </div>
                    <p className="text-[0.75rem] text-muted">
                      Received: {formatAddisWithGeez(evt.receivedAt)}
                      {evt.processedAt !== null
                        ? ` · Processed: ${formatAddisWithGeez(evt.processedAt)}`
                        : ' · Unprocessed'}
                      {evt.processingError !== null ? ` · Error: ${evt.processingError}` : ''}
                    </p>
                    <pre className="max-h-40 overflow-x-auto rounded border border-border bg-bg p-2 font-mono text-[0.75rem] text-text">
                      {evt.rawBodyText}
                    </pre>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
