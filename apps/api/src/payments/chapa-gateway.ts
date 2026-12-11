import type { Logger } from 'pino';
import { AppError, CURRENCY_ETB, minorToEtbString } from '@exit-pass/shared';

export const DEFAULT_CHAPA_API_BASE_URL = 'https://api.chapa.co/v1';
export const DEFAULT_CHAPA_GATEWAY_TIMEOUT_MS = 8000;

export interface ChapaInitializeInput {
  readonly txRef: string;
  readonly amountMinor: number;
  readonly currency: typeof CURRENCY_ETB;
  readonly returnUrl: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly phoneNumber?: string | undefined;
  readonly productTitle: string;
}

export interface ChapaInitializeResult {
  readonly checkoutUrl: string;
}

export interface ChapaGateway {
  readonly providerName: 'chapa' | 'chapa_mock';
  initializeCheckout(input: ChapaInitializeInput): Promise<ChapaInitializeResult>;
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
  const timeoutMs = options.timeoutMs ?? DEFAULT_CHAPA_GATEWAY_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    providerName: 'chapa',
    async initializeCheckout(input: ChapaInitializeInput): Promise<ChapaInitializeResult> {
      const amount = minorToEtbString(input.amountMinor);
      const endpoint = `${baseUrl}/transaction/initialize`;

      const requestBody: Record<string, unknown> = {
        amount,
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
      if (input.phoneNumber !== undefined && input.phoneNumber.length > 0) {
        requestBody['phone_number'] = input.phoneNumber;
      }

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
          },
          'chapa_initialize_http_error',
        );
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
  };
}
