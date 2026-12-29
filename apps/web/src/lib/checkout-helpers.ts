import { formatAddisAbabaDate } from '@exit-pass/shared';
import type { OrderStatusDetail } from './api-client.ts';

const CHECKOUT_ORDER_STORAGE_KEY = 'exitpass.checkout_order.v1';
const CHECKOUT_TOKEN_SESSION_KEY = 'exitpass.checkout_token.v1';

export interface StoredCheckoutOrder {
  readonly orderId: string;
  readonly txRef?: string | null | undefined;
}

export type CheckoutStatusPhase =
  'checking' | 'active' | 'failed' | 'expired' | 'needs_review' | 'inactive';

export interface CheckoutStatusViewModel {
  readonly phase: CheckoutStatusPhase;
  readonly headline: string;
  readonly description: string;
  readonly shouldPoll: boolean;
}

/** Format an ISO UTC timestamp in Africa/Addis_Ababa in plain English. */
export function formatSittingValidityLabel(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  return formatAddisAbabaDate(date);
}

/** Persist the active checkout order reference locally so redirects and refreshes stay linked. */
export function saveStoredCheckoutOrder(order: StoredCheckoutOrder | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (order === null) {
      window.localStorage.removeItem(CHECKOUT_ORDER_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(CHECKOUT_ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // Ignore storage failures on restricted private browsers.
  }
}

/** Load the most recent checkout order reference stored by the browser. */
export function loadStoredCheckoutOrder(): StoredCheckoutOrder | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CHECKOUT_ORDER_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCheckoutOrder>;
    if (typeof parsed.orderId !== 'string' || parsed.orderId.trim().length === 0) {
      return null;
    }
    return {
      orderId: parsed.orderId.trim(),
      txRef:
        typeof parsed.txRef === 'string' && parsed.txRef.trim().length > 0 ? parsed.txRef : null,
    };
  } catch {
    return null;
  }
}

/** Store a short-lived checkout-only JWT in sessionStorage across Chapa browser redirects. */
export function saveTransientCheckoutToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token === null || token.trim().length === 0) {
      window.sessionStorage.removeItem(CHECKOUT_TOKEN_SESSION_KEY);
      return;
    }
    window.sessionStorage.setItem(CHECKOUT_TOKEN_SESSION_KEY, token);
  } catch {
    // Ignore restricted browser storage errors.
  }
}

/** Load the transient checkout-only JWT if present in sessionStorage. */
export function loadTransientCheckoutToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const token = window.sessionStorage.getItem(CHECKOUT_TOKEN_SESSION_KEY);
    return token !== null && token.trim().length > 0 ? token : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the order ID for `/checkout/status`.
 * Deliberately ignores untrusted redirect query params like `?status=success` (`BR-002`).
 */
export function resolveCheckoutOrderId(
  search: string,
  stored: StoredCheckoutOrder | null,
): string | null {
  const params = new URLSearchParams(search);
  const queryOrderId = params.get('orderId')?.trim();
  if (queryOrderId !== undefined && queryOrderId.length > 0) {
    return queryOrderId;
  }
  return stored?.orderId ?? null;
}

/**
 * Map server-authoritative order & entitlement state into plain-English UI status copy.
 * Never leaks internal enums (`DISPUTED`, `tx_ref`, etc.) or trusts client redirect params.
 */
export function getCheckoutStatusViewModel(
  order: OrderStatusDetail | null,
): CheckoutStatusViewModel {
  if (order === null || order.status === 'PENDING') {
    return {
      phase: 'checking',
      headline: 'Checking your payment...',
      description: 'This usually takes a few seconds to 2 minutes.',
      shouldPoll: true,
    };
  }

  if (order.status === 'PAID') {
    if (order.entitlementStatus === 'ACTIVE') {
      return {
        phase: 'active',
        headline: 'Full Access Active',
        description: 'All timed exams, Practice Mode, and offline study are now unlocked.',
        shouldPoll: false,
      };
    }

    if (order.entitlementStatus === 'EXPIRED') {
      return {
        phase: 'expired',
        headline: 'Full Access Ended',
        description: 'Your Full Access has ended. Unlock again whenever you are ready.',
        shouldPoll: false,
      };
    }

    if (order.entitlementStatus === 'REFUNDED' || order.entitlementStatus === 'REVOKED') {
      return {
        phase: 'inactive',
        headline: 'Full Access Not Active',
        description:
          'This access is no longer active. Please message @Exit_pass on Telegram if you have questions.',
        shouldPoll: false,
      };
    }

    return {
      phase: 'checking',
      headline: 'Checking your payment...',
      description:
        'We are still checking your payment. Tap Check Again if this takes longer than 1 minute.',
      shouldPoll: true,
    };
  }

  if (order.status === 'FAILED') {
    return {
      phase: 'failed',
      headline: 'Payment Not Finished',
      description:
        'Your payment did not finish, so Full Access is not active yet. Try again or message us on Telegram.',
      shouldPoll: false,
    };
  }

  if (order.status === 'EXPIRED') {
    return {
      phase: 'expired',
      headline: 'Payment Time Ended',
      description:
        'This payment time finished before confirmation. Start a new payment whenever you are ready.',
      shouldPoll: false,
    };
  }

  if (order.status === 'DISPUTED') {
    return {
      phase: 'needs_review',
      headline: 'Payment Needs a Quick Check',
      description:
        'Our team needs to check your payment. Copy the payment reference number below and send it to @Exit_pass on Telegram.',
      shouldPoll: false,
    };
  }

  return {
    phase: 'inactive',
    headline: 'Payment Returned',
    description:
      'Your money was returned, so Full Access is not active. Message @Exit_pass on Telegram if you need help.',
    shouldPoll: false,
  };
}

/** Resolve the payment reference number to show and copy. */
export function formatPaymentReference(
  order: Pick<OrderStatusDetail, 'orderId' | 'txRef'> | null,
  fallback?: StoredCheckoutOrder | null,
): string | null {
  if (order?.txRef !== null && order?.txRef !== undefined && order.txRef.trim().length > 0) {
    return order.txRef;
  }
  if (
    fallback?.txRef !== null &&
    fallback?.txRef !== undefined &&
    fallback.txRef.trim().length > 0
  ) {
    return fallback.txRef;
  }
  if (order?.orderId !== undefined && order.orderId.trim().length > 0) {
    return order.orderId;
  }
  if (fallback?.orderId !== undefined && fallback.orderId.trim().length > 0) {
    return fallback.orderId;
  }
  return null;
}

/** Generate a fresh UUID v4 idempotency key for order creation. */
export function createClientIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `order-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Copy text to clipboard with fallback for older mobile browsers. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText !== undefined) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback.
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const GROUP_DISCOUNT_PRICE_ETB = 169;

export const GROUP_OFFER_SHARE_MESSAGE =
  "Hey! Let's team up on Exit_Pass (https://exitpass.com.et) — if 5 of us unlock together, we each pay 169 ETB instead of 249 ETB for all MoE blueprint mock exams. Message @Exit_pass for our 5 codes!";

export interface DepartmentPassPricing {
  readonly priceEtb: number;
  readonly regularEtb: number;
  readonly tierLabel: string;
}

/** Resolve department Full Access pricing tier from published exam count. */
export function resolveDepartmentPassPricing(examCount: number): DepartmentPassPricing {
  if (examCount >= 10) {
    return { priceEtb: 249, regularEtb: 450, tierLabel: 'Flagship Department Pass' };
  }
  if (examCount >= 4) {
    return { priceEtb: 199, regularEtb: 350, tierLabel: 'Standard Department Pass' };
  }
  return { priceEtb: 129, regularEtb: 200, tierLabel: 'Compact Department Pass' };
}

/** Show the 169 ETB group discount callout only when the individual price exceeds 169 ETB. */
export function shouldShowGroupDiscountCallout(priceEtb: number | null | undefined): boolean {
  return (
    typeof priceEtb === 'number' &&
    Number.isFinite(priceEtb) &&
    priceEtb > GROUP_DISCOUNT_PRICE_ETB
  );
}
