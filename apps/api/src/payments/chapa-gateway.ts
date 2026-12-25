import type { Logger } from 'pino';
import { AppError, CURRENCY_ETB, etbToMinor, minorToEtbString } from '@exit-pass/shared';
import { PAYMENT_NOT_LIVE_YET_MESSAGE } from './payments-liveness.ts';

export const DEFAULT_CHAPA_API_BASE_URL = 'https://api.chapa.co/v1';
export const DEFAULT_CHAPA_GATEWAY_TIMEOUT_MS = 8000;

export interface ChapaInitializeInput {
  readonly txRef: string;
  readonly amountMinor: number;
  readonly currency: typeof CURRENCY_ETB;
  readonly returnUrl: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly email?: string | undefined;
  readonly phoneNumber?: string | undefined;
  readonly productTitle: string;
}

export interface ChapaInitializeResult {
  readonly checkoutUrl: string;
}

export interface ChapaVerifyResult {
  readonly status: string;
  readonly txRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly providerRef?: string | undefined;
  readonly paymentChannel?: string | undefined;
}

export interface ChapaGateway {
  readonly providerName: 'chapa' | 'chapa_mock';
  initializeCheckout(input: ChapaInitializeInput): Promise<ChapaInitializeResult>;
  verifyTransaction(txRef: string): Promise<ChapaVerifyResult>;
}

export interface ChapaHttpGatewayOptions {
  readonly secretKey: string;
  readonly baseUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly logger?: Logger | undefined;
}

export interface MockChapaGatewayOptions {
  readonly logger?: Logger | undefined;
  readonly onInitialize?: ((input: ChapaInitializeInput) => void) | undefined;
  readonly onVerify?:
    ((txRef: string) => ChapaVerifyResult | Promise<ChapaVerifyResult>) | undefined;
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.includes('aborted'))
  );
}

function extractCheckoutUrl(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) {
    return undefined;
  }

  const record = payload as Record<string, unknown>;
  const data = record['data'];
  const rawUrl =
    typeof data === 'object' && data !== null
      ? (data as Record<string, unknown>)['checkout_url']
      : record['checkout_url'];

  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return undefined;
  }

  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function formatChapaDescription(productTitle: string): string {
  const sanitized = productTitle.replace(/[^a-zA-Z0-9\s._-]/g, ' ').trim();
  return (sanitized.length > 0 ? sanitized : 'Exit_Pass Season Pass').slice(0, 100);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractChapaErrorMessage(payload: unknown): string {
  if (!isRecord(payload)) {
    return '';
  }
  const nestedData = isRecord(payload['data']) ? payload['data'] : undefined;
  const candidates = [
    payload['message'],
    payload['error'],
    payload['error_message'],
    payload['description'],
    nestedData?.['message'],
    nestedData?.['error'],
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate;
    }
  }
  return '';
}

const CHAPA_NOT_LIVE_MESSAGE_PATTERN =
  /merchant|api[_\s-]?key|secret[_\s-]?key|invalid (api )?key|unverified|not (yet )?(verified|activated|live)|account (not |is )?activ|activation|unconfigured|configuration|not enabled|disabled/i;

function isChapaNotLiveResponse(status: number, payload: unknown): boolean {
  if (status === 401 || status === 402 || status === 403) {
    return true;
  }
  return CHAPA_NOT_LIVE_MESSAGE_PATTERN.test(extractChapaErrorMessage(payload));
}

function parseOptionalBoundedString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : undefined;
}

function parseChapaAmountMinor(rawAmount: unknown): number | undefined {
  if (typeof rawAmount === 'number') {
    if (!Number.isFinite(rawAmount) || rawAmount < 0) {
      return undefined;
    }
    try {
      return etbToMinor(String(rawAmount));
    } catch {
      return undefined;
    }
  }
  if (typeof rawAmount === 'string') {
    try {
      return etbToMinor(rawAmount);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function isChapaV2BaseUrl(baseUrl: string): boolean {
  return baseUrl.toLowerCase().includes('chapa.global') || /\/v2$/i.test(baseUrl);
}

function formatChapaV2PhoneNumber(rawPhone: string | undefined): string | undefined {
  if (rawPhone === undefined) {
    return undefined;
  }
  const trimmed = rawPhone.trim().replace(/^\+/, '');
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseChapaV2MinorUnits(rawAmount: unknown): number | undefined {
  if (typeof rawAmount === 'number') {
    return Number.isSafeInteger(rawAmount) && rawAmount >= 0 ? rawAmount : undefined;
  }
  if (typeof rawAmount === 'string') {
    const trimmed = rawAmount.trim();
    if (!/^\d+$/.test(trimmed)) {
      return undefined;
    }
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
  }
  return undefined;
}

function parseChapaVerifyResponse(
  payload: unknown,
  requestedTxRef: string,
  isV2: boolean,
): ChapaVerifyResult | undefined {
  if (!isRecord(payload)) {
    return undefined;
  }

  const topLevelStatus =
    typeof payload['status'] === 'string' ? payload['status'].trim().toLowerCase() : undefined;
  const rawData = payload['data'];

  if (rawData === null && topLevelStatus !== undefined && topLevelStatus !== 'success') {
    return {
      status: topLevelStatus,
      txRef: requestedTxRef,
      amountMinor: 0,
      currency: CURRENCY_ETB,
    };
  }

  const source = isRecord(rawData) ? rawData : payload;
  const rawStatus =
    typeof source['status'] === 'string'
      ? source['status']
      : typeof payload['status'] === 'string'
        ? payload['status']
        : undefined;
  if (rawStatus === undefined || rawStatus.trim().length === 0) {
    return undefined;
  }
  const status = rawStatus.trim().toLowerCase();

  const rawTxRef =
    typeof source['tx_ref'] === 'string'
      ? source['tx_ref'].trim()
      : typeof source['merchant_reference'] === 'string'
        ? source['merchant_reference'].trim()
        : '';
  const txRef = rawTxRef.length > 0 ? rawTxRef : status === 'success' ? '' : requestedTxRef;
  if (txRef.length === 0) {
    return undefined;
  }

  const parsedAmountMinor = isV2
    ? parseChapaV2MinorUnits(source['amount'])
    : parseChapaAmountMinor(source['amount']);
  if (parsedAmountMinor === undefined) {
    if (status === 'success') {
      return undefined;
    }
  }

  const rawCurrency =
    typeof source['currency'] === 'string' ? source['currency'].trim().toUpperCase() : '';
  if (status === 'success' && rawCurrency.length === 0) {
    return undefined;
  }

  const providerRef =
    parseOptionalBoundedString(source['reference'], 120) ??
    parseOptionalBoundedString(source['chapa_reference'], 120);
  const paymentChannel =
    parseOptionalBoundedString(source['method'], 48) ??
    parseOptionalBoundedString(source['payment_method'], 48) ??
    parseOptionalBoundedString(source['payment_type'], 48) ??
    parseOptionalBoundedString(source['type'], 48);

  return {
    status,
    txRef,
    amountMinor: parsedAmountMinor ?? 0,
    currency: rawCurrency.length > 0 ? rawCurrency : CURRENCY_ETB,
    ...(providerRef !== undefined ? { providerRef } : {}),
    ...(paymentChannel !== undefined ? { paymentChannel } : {}),
  };
}

/**
 * Production/sandbox HTTP adapter for Chapa `/v1/transaction/initialize` (`docs/05`).
 * Enforces integer minor-unit -> exact ETB string conversion and an 8s gateway timeout.
 */
export function createChapaHttpGateway(options: ChapaHttpGatewayOptions): ChapaGateway {
  const secretKey = options.secretKey.trim();
  if (secretKey.length === 0) {
    throw new Error('CHAPA_SECRET_KEY is required for HTTP Chapa gateway');
  }

  const baseUrl = (options.baseUrl ?? DEFAULT_CHAPA_API_BASE_URL).replace(/\/+$/, '');
  const isV2 = isChapaV2BaseUrl(baseUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_CHAPA_GATEWAY_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    providerName: 'chapa',
    async initializeCheckout(input: ChapaInitializeInput): Promise<ChapaInitializeResult> {
      const endpoint = isV2 ? `${baseUrl}/payments/hosted` : `${baseUrl}/transaction/initialize`;

      const requestBody: Record<string, unknown> = isV2
        ? {
            amount: input.amountMinor,
            currency: input.currency,
            merchant_reference: input.txRef,
            return_url: input.returnUrl,
            customer: {
              first_name: input.firstName,
              last_name: input.lastName,
              email: input.email?.trim() || 'learner@exitpass.et',
              ...(formatChapaV2PhoneNumber(input.phoneNumber) !== undefined
                ? { phone_number: formatChapaV2PhoneNumber(input.phoneNumber) }
                : {}),
            },
            customization: {
              title: 'Exit_Pass',
              description: formatChapaDescription(input.productTitle),
            },
          }
        : (() => {
            const v1Body: Record<string, unknown> = {
              amount: minorToEtbString(input.amountMinor),
              currency: input.currency,
              tx_ref: input.txRef,
              return_url: input.returnUrl,
              first_name: input.firstName,
              last_name: input.lastName,
              customization: {
                title: 'Exit_Pass',
                description: formatChapaDescription(input.productTitle),
              },
            };
            if (input.email !== undefined && input.email.trim().length > 0) {
              v1Body['email'] = input.email.trim();
            }
            if (input.phoneNumber !== undefined && input.phoneNumber.length > 0) {
              v1Body['phone_number'] = input.phoneNumber;
            }
            return v1Body;
          })();

      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err: unknown) {
        if (isTimeoutError(err)) {
          options.logger?.warn(
            { event: 'chapa_initialize_timeout', txRef: input.txRef, timeoutMs },
            'chapa_initialize_timeout',
          );
          throw new AppError('GATEWAY_TIMEOUT', 'Payment gateway timed out; please retry');
        }
        options.logger?.error(
          {
            event: 'chapa_initialize_network_error',
            txRef: input.txRef,
            message: err instanceof Error ? err.message : 'Unknown fetch error',
          },
          'chapa_initialize_network_error',
        );
        throw new AppError('SERVICE_UNAVAILABLE', 'Payment gateway is temporarily unavailable');
      }

      let parsedBody: unknown;
      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }

      if (!response.ok) {
        options.logger?.warn(
          {
            event: 'chapa_initialize_http_error',
            txRef: input.txRef,
            statusCode: response.status,
            notLive: isChapaNotLiveResponse(response.status, parsedBody),
          },
          'chapa_initialize_http_error',
        );
        if (isChapaNotLiveResponse(response.status, parsedBody)) {
          throw new AppError('PAYMENT_NOT_LIVE_YET', PAYMENT_NOT_LIVE_YET_MESSAGE);
        }
        throw new AppError('SERVICE_UNAVAILABLE', 'Payment gateway could not start checkout');
      }

      const checkoutUrl = extractCheckoutUrl(parsedBody);
      if (checkoutUrl === undefined) {
        options.logger?.error(
          { event: 'chapa_initialize_invalid_response', txRef: input.txRef },
          'chapa_initialize_invalid_response',
        );
        throw new AppError('SERVICE_UNAVAILABLE', 'Payment gateway returned an invalid response');
      }

      return { checkoutUrl };
    },

    async verifyTransaction(txRef: string): Promise<ChapaVerifyResult> {
      const trimmedTxRef = txRef.trim();
      const endpoint = isV2
        ? `${baseUrl}/payments/${encodeURIComponent(trimmedTxRef)}/verify`
        : `${baseUrl}/transaction/verify/${encodeURIComponent(trimmedTxRef)}`;

      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${secretKey}`,
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err: unknown) {
        if (isTimeoutError(err)) {
          options.logger?.warn(
            { event: 'chapa_verify_timeout', txRef: trimmedTxRef, timeoutMs },
            'chapa_verify_timeout',
          );
          throw new AppError('GATEWAY_TIMEOUT', 'Payment verification timed out; please retry');
        }
        options.logger?.error(
          {
            event: 'chapa_verify_network_error',
            txRef: trimmedTxRef,
            message: err instanceof Error ? err.message : 'Unknown fetch error',
          },
          'chapa_verify_network_error',
        );
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          'Payment verification is temporarily unavailable',
        );
      }

      let parsedBody: unknown;
      try {
        parsedBody = await response.json();
      } catch {
        parsedBody = null;
      }

      if (response.status === 401 || response.status === 402 || response.status === 403) {
        options.logger?.warn(
          {
            event: 'chapa_verify_not_live',
            txRef: trimmedTxRef,
            statusCode: response.status,
          },
          'chapa_verify_not_live',
        );
        throw new AppError('PAYMENT_NOT_LIVE_YET', PAYMENT_NOT_LIVE_YET_MESSAGE);
      }

      if (response.status === 404) {
        options.logger?.warn(
          { event: 'chapa_verify_not_found', txRef: trimmedTxRef },
          'chapa_verify_not_found',
        );
        throw new AppError('NOT_FOUND', 'Payment transaction was not found at payment gateway');
      }

      if (!response.ok) {
        options.logger?.warn(
          {
            event: 'chapa_verify_http_error',
            txRef: trimmedTxRef,
            statusCode: response.status,
            notLive: isChapaNotLiveResponse(response.status, parsedBody),
          },
          'chapa_verify_http_error',
        );
        if (isChapaNotLiveResponse(response.status, parsedBody)) {
          throw new AppError('PAYMENT_NOT_LIVE_YET', PAYMENT_NOT_LIVE_YET_MESSAGE);
        }
        throw new AppError('SERVICE_UNAVAILABLE', 'Payment verification failed at gateway');
      }

      const verified = parseChapaVerifyResponse(parsedBody, trimmedTxRef, isV2);
      if (verified === undefined) {
        options.logger?.error(
          { event: 'chapa_verify_invalid_response', txRef: trimmedTxRef },
          'chapa_verify_invalid_response',
        );
        throw new AppError(
          'SERVICE_UNAVAILABLE',
          'Payment gateway returned an invalid verify response',
        );
      }

      return verified;
    },
  };
}

/**
 * Placeholder gateway used when payments are intentionally not live yet (missing/placeholder
 * Chapa key, or PAYMENTS_LAUNCHING_SOON). It never reaches the network.
 */
export function createNotLiveChapaGateway(): ChapaGateway {
  return {
    providerName: 'chapa',
    async initializeCheckout(): Promise<ChapaInitializeResult> {
      throw new AppError('PAYMENT_NOT_LIVE_YET', PAYMENT_NOT_LIVE_YET_MESSAGE);
    },
    async verifyTransaction(): Promise<ChapaVerifyResult> {
      throw new AppError('PAYMENT_NOT_LIVE_YET', PAYMENT_NOT_LIVE_YET_MESSAGE);
    },
  };
}

/**
 * Local/test Chapa adapter used until OQ-08 live merchant credentials are provisioned.
 */
export function createMockChapaGateway(options: MockChapaGatewayOptions = {}): ChapaGateway {
  return {
    providerName: 'chapa_mock',
    async initializeCheckout(input: ChapaInitializeInput): Promise<ChapaInitializeResult> {
      options.onInitialize?.(input);

      options.logger?.info(
        {
          event: 'chapa_mock_initialize',
          txRef: input.txRef,
          amountMinor: input.amountMinor,
          currency: input.currency,
        },
        'chapa_mock_initialize',
      );

      return {
        checkoutUrl: `https://checkout.chapa.co/checkout/payment/${encodeURIComponent(input.txRef)}`,
      };
    },

    async verifyTransaction(txRef: string): Promise<ChapaVerifyResult> {
      if (options.onVerify !== undefined) {
        return options.onVerify(txRef);
      }

      options.logger?.info({ event: 'chapa_mock_verify', txRef }, 'chapa_mock_verify');
      return {
        status: 'pending',
        txRef,
        amountMinor: 0,
        currency: CURRENCY_ETB,
      };
    },
  };
}
