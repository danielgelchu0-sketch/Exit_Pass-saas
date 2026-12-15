import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';

export interface SendOtpSmsInput {
  readonly toE164: string;
  readonly code: string;
  readonly expiresInMinutes: number;
}

export interface SmsSendResult {
  readonly provider: string;
  readonly messageId: string;
  readonly acceptedAt: string;
}

export interface SmsGateway {
  readonly providerName: string;
  sendOtp(input: SendOtpSmsInput): Promise<SmsSendResult>;
}

export interface MockSmsGatewayOptions {
  readonly logger?: Logger | undefined;
  readonly onSend?: ((input: SendOtpSmsInput) => void) | undefined;
}

export const DEFAULT_SMSETHIOPIA_BASE_URL = 'https://smsethiopia.com';
export const DEFAULT_SMS_TIMEOUT_MS = 8000;

export interface SmsEthiopiaGatewayOptions {
  readonly apiKey: string;
  readonly baseUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly logger?: Logger | undefined;
}

function buildOtpMessageText(input: SendOtpSmsInput): string {
  return `Your Exit_Pass verification code is ${input.code}. Valid for ${input.expiresInMinutes} min.`;
}

function normalizeSmsEthiopiaMsisdn(toE164: string): string {
  return toE164.trim().replace(/^\+/, '');
}

/**
 * SMSEthiopia REST adapter (`POST /api/sms/send`, `KEY` header, `msisdn` without `+`).
 * Never logs the raw OTP code, API key, or unmasked phone number.
 */
export function createSmsEthiopiaGateway(options: SmsEthiopiaGatewayOptions): SmsGateway {
  const apiKey = options.apiKey.trim();
  if (apiKey.length === 0) {
    throw new Error('SMSETHIOPIA_API_KEY must not be empty');
  }

  const baseUrl = (options.baseUrl?.trim() || DEFAULT_SMSETHIOPIA_BASE_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? DEFAULT_SMS_TIMEOUT_MS;
  const fetchFn = options.fetchImpl ?? fetch;

  return {
    providerName: 'smsethiopia',
    async sendOtp(input: SendOtpSmsInput): Promise<SmsSendResult> {
      const messageId = randomUUID();
      const acceptedAt = new Date().toISOString();
      const msisdn = normalizeSmsEthiopiaMsisdn(input.toE164);

      const response = await fetchFn(`${baseUrl}/api/sms/send`, {
        method: 'POST',
        headers: {
          KEY: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          msisdn,
          text: buildOtpMessageText(input),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const errorBody = (await response.text().catch(() => '')).slice(0, 200);
        options.logger?.error(
          {
            event: 'sms_gateway_http_error',
            provider: 'smsethiopia',
            statusCode: response.status,
            phone: input.toE164,
            errorBody,
          },
          'sms_gateway_http_error',
        );
        throw new Error(`SMSEthiopia request failed with HTTP ${response.status}`);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error('SMSEthiopia returned non-JSON response');
      }

      const payloadObj =
        typeof payload === 'object' && payload !== null
          ? (payload as Record<string, unknown>)
          : null;

      if (
        payloadObj === null ||
        !(payloadObj['sent'] === true || payloadObj['status'] === 'success')
      ) {
        const providerMessage =
          payloadObj !== null && typeof payloadObj['description'] === 'string'
            ? payloadObj['description'].slice(0, 200)
            : payloadObj !== null && typeof payloadObj['message'] === 'string'
              ? payloadObj['message'].slice(0, 200)
              : 'non-success';
        options.logger?.error(
          {
            event: 'sms_gateway_rejected',
            provider: 'smsethiopia',
            phone: input.toE164,
            providerMessage,
          },
          'sms_gateway_rejected',
        );
        throw new Error(`SMSEthiopia returned non-success delivery status (${providerMessage})`);
      }

      const providerMessageId =
        typeof payloadObj['id'] === 'string' && payloadObj['id'].length > 0
          ? payloadObj['id']
          : messageId;

      // Pino logger masks `phone` to +2519****1234; raw OTP `code` and API key are omitted.
      options.logger?.info(
        {
          event: 'sms_otp_dispatched',
          provider: 'smsethiopia',
          phone: input.toE164,
          expiresInMinutes: input.expiresInMinutes,
          messageId: providerMessageId,
        },
        'sms_otp_dispatched',
      );

      return {
        provider: 'smsethiopia',
        messageId: providerMessageId,
        acceptedAt,
      };
    },
  };
}

/**
 * Local/test SMS gateway adapter used until OQ-05 live Ethiopian SMS provider
 * credentials and endpoint contract are verified and provisioned.
 * Never logs the raw OTP code or unmasked phone number.
 */
export function createMockSmsGateway(options: MockSmsGatewayOptions = {}): SmsGateway {
  return {
    providerName: 'mock',
    async sendOtp(input: SendOtpSmsInput): Promise<SmsSendResult> {
      const messageId = randomUUID();
      const acceptedAt = new Date().toISOString();

      // Test-only observer hook; production callers omit onSend.
      options.onSend?.(input);

      // Pino logger masks `phone` to +2519****1234; raw OTP `code` is intentionally omitted.
      options.logger?.info(
        {
          event: 'sms_otp_dispatched',
          provider: 'mock',
          phone: input.toE164,
          expiresInMinutes: input.expiresInMinutes,
          messageId,
        },
        'sms_otp_dispatched',
      );

      return {
        provider: 'mock',
        messageId,
        acceptedAt,
      };
    },
  };
}
