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
