export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'ENTITLEMENT_REQUIRED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'ATTEMPT_LOCKED'
  | 'NOT_SUBMITTED'
  | 'LOCKED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'GATEWAY_TIMEOUT'
  | 'PAYMENT_NOT_LIVE_YET';

export const ERROR_STATUS_MAP: Readonly<Record<ApiErrorCode, number>> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  ENTITLEMENT_REQUIRED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  ATTEMPT_LOCKED: 409,
  NOT_SUBMITTED: 409,
  LOCKED: 423,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
  GATEWAY_TIMEOUT: 504,
  PAYMENT_NOT_LIVE_YET: 503,
};

export interface ApiErrorEnvelope {
  readonly error: {
    readonly code: ApiErrorCode;
    readonly message: string;
    readonly details?: Record<string, unknown>;
  };
}

export class AppError extends Error {
  public readonly code: ApiErrorCode;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  public constructor(code: ApiErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = ERROR_STATUS_MAP[code];
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function toErrorEnvelope(err: AppError): ApiErrorEnvelope {
  if (err.details !== undefined) {
    return {
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    };
  }
  return {
    error: {
      code: err.code,
      message: err.message,
    },
  };
}
