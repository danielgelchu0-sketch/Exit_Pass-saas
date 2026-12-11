export type InstitutionType = 'PUBLIC' | 'PRIVATE';

export interface DisciplineItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly amharicName: string | null;
  readonly isLaunched: boolean;
  readonly examQuestionCount: number | null;
  readonly examDurationMinutes: number | null;
}

export interface InstitutionItem {
  readonly id: string;
  readonly name: string;
  readonly shortCode: string | null;
  readonly type: InstitutionType;
  readonly region: string | null;
  readonly isActive: boolean;
}

export interface LearnerUser {
  readonly id: string;
  readonly role: string;
  readonly status: string;
  readonly displayName: string | null;
  readonly disciplineId: string | null;
  readonly institutionId: string | null;
  readonly freeMocksUsed: number;
  readonly dataSaverPref: boolean;
  readonly phone: string;
}

export interface AuthSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly user: LearnerUser;
}

export interface OtpRequestResponse {
  readonly challengeId: string;
  readonly expiresAt: string;
  readonly resendAfterSec: number;
}

export interface UpdateProfilePayload {
  readonly displayName?: string | null | undefined;
  readonly disciplineId?: string | undefined;
  readonly institutionId?: string | undefined;
  readonly dataSaverPref?: boolean | undefined;
}

export type ExamAttemptMode = 'TIMED' | 'TUTOR';
export type ExamAttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED_SUBMITTED' | 'CANCELLED';

export interface MockExamItem {
  readonly id: string;
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly title: string;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly questionCount: number;
}

export interface ListMocksResponse {
  readonly mocks: readonly MockExamItem[];
  readonly freeMocksRemaining: number;
  readonly hasActivePass: boolean;
}

export interface StartAttemptPayload {
  readonly mode: ExamAttemptMode;
  readonly mockExamId?: string | undefined;
  readonly blueprintModuleId?: string | undefined;
  readonly questionLimit?: number | undefined;
}

export interface StartAttemptResponse {
  readonly attemptId: string;
  readonly startedAt: string;
  readonly expiresAt: string | null;
  readonly mode: ExamAttemptMode;
}

export interface AttemptQuestionOption {
  readonly id: string;
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly bodyRenderedHtml: string | null;
  readonly isCorrect?: boolean | undefined;
}

export interface AttemptQuestionExplanation {
  readonly rationaleMarkdown: string;
  readonly rationaleHtml: string | null;
  readonly amharicConceptNotes: string | null;
}

export interface AttemptDeliveryItem {
  readonly questionId: string;
  readonly sortOrder: number;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly selectedOptionId: string | null;
  readonly isFlagged: boolean;
  readonly options: readonly AttemptQuestionOption[];
  readonly explanation?: AttemptQuestionExplanation | null | undefined;
}

export interface GetAttemptItemsResponse {
  readonly attemptId: string;
  readonly mode: ExamAttemptMode;
  readonly status: ExamAttemptStatus;
  readonly totalCount: number;
  readonly offset: number;
  readonly limit: number;
  readonly items: readonly AttemptDeliveryItem[];
}

export interface SaveResponseInput {
  readonly questionId: string;
  readonly selectedOptionId?: string | null | undefined;
  readonly isFlagged?: boolean | undefined;
  readonly timeSpentSeconds?: number | undefined;
}

export interface TutorResponseFeedback {
  readonly questionId: string;
  readonly selectedOptionId: string | null;
  readonly isCorrect: boolean | null;
  readonly correctOptionId: string | null;
  readonly explanation: AttemptQuestionExplanation | null;
}

export interface SaveAttemptResponsesResponse {
  readonly savedCount: number;
  readonly serverTime: string;
  readonly feedback?: readonly TutorResponseFeedback[] | undefined;
}

export interface SubmitAttemptResponse {
  readonly attemptId: string;
  readonly status: ExamAttemptStatus;
  readonly scoreCorrect: number;
  readonly scoreTotal: number;
  readonly scorePercent: number;
  readonly passMarkPercent: number;
  readonly passed: boolean;
}

export interface ModuleBreakdownItem {
  readonly blueprintModuleId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly totalCount: number;
  readonly correctCount: number;
  readonly accuracyPercent: number;
}

export interface AttemptReviewItem {
  readonly questionId: string;
  readonly sortOrder: number;
  readonly blueprintModuleId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly selectedOptionId: string | null;
  readonly correctOptionId: string | null;
  readonly isCorrect: boolean;
  readonly isFlagged: boolean;
  readonly timeSpentSeconds: number;
  readonly options: readonly AttemptQuestionOption[];
  readonly explanation: AttemptQuestionExplanation | null;
}

export interface AttemptResultSummary {
  readonly id: string;
  readonly mode: ExamAttemptMode;
  readonly status: ExamAttemptStatus;
  readonly verificationStatus: string;
  readonly startedAt: string;
  readonly expiresAt: string | null;
  readonly submittedAt: string | null;
  readonly scoreCorrect: number;
  readonly scoreTotal: number;
  readonly scorePercent: number;
}

export interface GetAttemptResultResponse {
  readonly attempt: AttemptResultSummary;
  readonly passed: boolean;
  readonly passMarkPercent: number;
  readonly moduleBreakdown: readonly ModuleBreakdownItem[];
  readonly itemsWithRationales: readonly AttemptReviewItem[];
}

export type ErrorContext =
  'otp-request' | 'otp-verify' | 'profile' | 'catalog' | 'exam' | 'general';

export class ClientRequestError extends Error {
  public readonly status: number | undefined;
  public readonly code: string | undefined;
  public readonly userMessage: string;
  public readonly requiresReauth: boolean;

  public constructor(
    userMessage: string,
    options?: {
      status?: number | undefined;
      code?: string | undefined;
      requiresReauth?: boolean | undefined;
    },
  ) {
    super(userMessage);
    this.name = 'ClientRequestError';
    this.status = options?.status;
    this.code = options?.code;
    this.userMessage = userMessage;
    this.requiresReauth = options?.requiresReauth ?? false;
  }
}

/**
 * Translate HTTP statuses and internal API error codes into plain, everyday English.
 * Never exposes raw HTTP status numbers or internal jargon (`ENTITLEMENT_REQUIRED`, etc.).
 */
export function toPlainEnglishErrorMessage(
  status: number | undefined,
  code?: string,
  context: ErrorContext = 'general',
): string {
  if (code === 'ENTITLEMENT_REQUIRED') {
    return 'Your 2 free exams are finished. Get a Season Pass to unlock all exams, practice mode, and offline study.';
  }
  if (code === 'ATTEMPT_LOCKED') {
    return 'Your exam time has ended. Loading your results now.';
  }
  if (code === 'NOT_SUBMITTED') {
    return 'This exam is still in progress. Finish and submit to view your results.';
  }
  if (code === 'RATE_LIMITED' || status === 429) {
    return 'Too many tries. Please wait 1 minute and try again.';
  }
  if (code === 'LOCKED' || status === 423) {
    return 'Too many wrong tries. Please request a new verification code.';
  }
  if (code === 'UNAUTHORIZED' || status === 401) {
    if (context === 'otp-verify') {
      return 'That code did not match or has expired. Check the 6 digits or request a new code.';
    }
    return 'Please sign in again.';
  }
  if (code === 'FORBIDDEN' || status === 403) {
    if (context === 'otp-verify') {
      return 'This account already has 3 active devices or is currently unavailable. Message @Exit_pass on Telegram for help.';
    }
    return 'You do not have access to this action right now.';
  }
  if (code === 'NOT_FOUND' || status === 404) {
    return 'We could not find that option. Please refresh the list and try again.';
  }
  if (code === 'VALIDATION_ERROR' || status === 400) {
    if (context === 'otp-request') {
      return 'Enter a valid Ethiopian mobile number (like 0911234567) and accept the terms to continue.';
    }
    if (context === 'otp-verify') {
      return 'Enter the 6-digit code sent to your phone.';
    }
    if (context === 'profile') {
      return 'Please check your name, department, and university selections and try again.';
    }
    return 'Please check the details you entered and try again.';
  }
  if (code === 'GATEWAY_TIMEOUT' || status === 504 || status === undefined) {
    return 'Connection is slow. Please try again.';
  }
  return 'Something went wrong. Please try again.';
}

export interface ApiClientDeps {
  readonly baseUrl?: string | undefined;
  readonly fetchFn?: typeof fetch | undefined;
}

export interface ExitPassApiClient {
  requestOtp(input: {
    readonly phone: string;
    readonly consentAccepted: boolean;
  }): Promise<OtpRequestResponse>;
  verifyOtp(input: {
    readonly challengeId: string;
    readonly code: string;
    readonly deviceFingerprint: string;
    readonly platformLabel: string;
  }): Promise<AuthSession>;
  refreshTokens(input: {
    readonly refreshToken: string;
    readonly deviceFingerprint: string;
  }): Promise<{ readonly accessToken: string; readonly refreshToken: string }>;
  logout(accessToken: string, refreshToken: string): Promise<void>;
  listDisciplines(launchedOnly?: boolean): Promise<readonly DisciplineItem[]>;
  listInstitutions(type?: InstitutionType): Promise<readonly InstitutionItem[]>;
  updateProfile(accessToken: string, payload: UpdateProfilePayload): Promise<LearnerUser>;
  listMocks(accessToken: string, disciplineId?: string): Promise<ListMocksResponse>;
  startAttempt(accessToken: string, payload: StartAttemptPayload): Promise<StartAttemptResponse>;
  getAttemptItems(
    accessToken: string,
    attemptId: string,
    options?: { readonly offset?: number | undefined; readonly limit?: number | undefined },
  ): Promise<GetAttemptItemsResponse>;
  saveAttemptResponses(
    accessToken: string,
    attemptId: string,
    responses: readonly SaveResponseInput[],
  ): Promise<SaveAttemptResponsesResponse>;
  submitAttempt(accessToken: string, attemptId: string): Promise<SubmitAttemptResponse>;
  getAttemptResult(accessToken: string, attemptId: string): Promise<GetAttemptResultResponse>;
}

function resolveDefaultBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env['VITE_API_BASE_URL'] as string | undefined)
      : undefined;
  if (configured !== undefined && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location.port === '5173') {
    return 'http://localhost:3000';
  }
  return '';
}

interface RawErrorEnvelope {
  readonly error?: {
    readonly code?: string | undefined;
  };
}

export function createApiClient(deps: ApiClientDeps = {}): ExitPassApiClient {
  const baseUrl = (deps.baseUrl ?? resolveDefaultBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = deps.fetchFn ?? fetch;

  async function sendRequest(
    path: string,
    init: RequestInit,
    context: ErrorContext,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, init);
    } catch {
      throw new ClientRequestError(toPlainEnglishErrorMessage(undefined, undefined, context));
    }

    if (!response.ok) {
      let errorCode: string | undefined;
      try {
        const body = (await response.json()) as RawErrorEnvelope;
        errorCode = body.error?.code;
      } catch {
        errorCode = undefined;
      }

      const message = toPlainEnglishErrorMessage(response.status, errorCode, context);
      throw new ClientRequestError(message, {
        status: response.status,
        code: errorCode,
        requiresReauth: response.status === 401 && context !== 'otp-verify',
      });
    }

    return response;
  }

  async function requestJson<T>(
    path: string,
    init: RequestInit,
    context: ErrorContext,
  ): Promise<T> {
    const response = await sendRequest(path, init, context);
    return (await response.json()) as T;
  }

  async function requestEmpty(
    path: string,
    init: RequestInit,
    context: ErrorContext,
  ): Promise<void> {
    await sendRequest(path, init, context);
  }

  return {
    async requestOtp(input): Promise<OtpRequestResponse> {
      return requestJson<OtpRequestResponse>(
        '/v1/auth/otp/request',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        },
        'otp-request',
      );
    },

    async verifyOtp(input): Promise<AuthSession> {
      return requestJson<AuthSession>(
        '/v1/auth/otp/verify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        },
        'otp-verify',
      );
    },

    async refreshTokens(input): Promise<{ accessToken: string; refreshToken: string }> {
      return requestJson<{ accessToken: string; refreshToken: string }>(
        '/v1/auth/refresh',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        },
        'general',
      );
    },

    async logout(accessToken: string, refreshToken: string): Promise<void> {
      await requestEmpty(
        '/v1/auth/logout',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ refreshToken }),
        },
        'general',
      );
    },

    async listDisciplines(launchedOnly = true): Promise<readonly DisciplineItem[]> {
      const qs = launchedOnly ? '?launchedOnly=true' : '';
      const data = await requestJson<{ readonly disciplines: readonly DisciplineItem[] }>(
        `/v1/catalog/disciplines${qs}`,
        { method: 'GET' },
        'catalog',
      );
      return data.disciplines;
    },

    async listInstitutions(type?: InstitutionType): Promise<readonly InstitutionItem[]> {
      const qs = type !== undefined ? `?type=${encodeURIComponent(type)}` : '';
      const data = await requestJson<{ readonly institutions: readonly InstitutionItem[] }>(
        `/v1/catalog/institutions${qs}`,
        { method: 'GET' },
        'catalog',
      );
      return data.institutions;
    },

    async updateProfile(accessToken: string, payload: UpdateProfilePayload): Promise<LearnerUser> {
      const data = await requestJson<{ readonly user: LearnerUser }>(
        '/v1/me/profile',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(payload),
        },
        'profile',
      );
      return data.user;
    },

    async listMocks(accessToken: string, disciplineId?: string): Promise<ListMocksResponse> {
      const qs =
        disciplineId !== undefined ? `?disciplineId=${encodeURIComponent(disciplineId)}` : '';
      return requestJson<ListMocksResponse>(
        `/v1/exams/mocks${qs}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'exam',
      );
    },

    async startAttempt(
      accessToken: string,
      payload: StartAttemptPayload,
    ): Promise<StartAttemptResponse> {
      return requestJson<StartAttemptResponse>(
        '/v1/exams/attempts',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(payload),
        },
        'exam',
      );
    },

    async getAttemptItems(
      accessToken: string,
      attemptId: string,
      options?: { readonly offset?: number | undefined; readonly limit?: number | undefined },
    ): Promise<GetAttemptItemsResponse> {
      const params = new URLSearchParams();
      if (options?.offset !== undefined) {
        params.set('offset', String(options.offset));
      }
      if (options?.limit !== undefined) {
        params.set('limit', String(options.limit));
      }
      const qs = params.toString();
      const suffix = qs.length > 0 ? `?${qs}` : '';
      return requestJson<GetAttemptItemsResponse>(
        `/v1/exams/attempts/${encodeURIComponent(attemptId)}/items${suffix}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'exam',
      );
    },

    async saveAttemptResponses(
      accessToken: string,
      attemptId: string,
      responses: readonly SaveResponseInput[],
    ): Promise<SaveAttemptResponsesResponse> {
      return requestJson<SaveAttemptResponsesResponse>(
        `/v1/exams/attempts/${encodeURIComponent(attemptId)}/responses`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ responses }),
        },
        'exam',
      );
    },

    async submitAttempt(accessToken: string, attemptId: string): Promise<SubmitAttemptResponse> {
      return requestJson<SubmitAttemptResponse>(
        `/v1/exams/attempts/${encodeURIComponent(attemptId)}/submit`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({}),
        },
        'exam',
      );
    },

    async getAttemptResult(
      accessToken: string,
      attemptId: string,
    ): Promise<GetAttemptResultResponse> {
      return requestJson<GetAttemptResultResponse>(
        `/v1/exams/attempts/${encodeURIComponent(attemptId)}/result`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'exam',
      );
    },
  };
}

const SESSION_STORAGE_KEY = 'exitpass.session.v1';
const DEVICE_FP_STORAGE_KEY = 'exitpass.device_fp.v1';

export function loadStoredSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.refreshToken !== 'string' ||
      parsed.user === undefined ||
      typeof parsed.user.id !== 'string'
    ) {
      return null;
    }
    return parsed as AuthSession;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AuthSession | null): void {
  if (typeof window === 'undefined') return;
  if (session === null) {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
    return;
  }
  window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

export function getOrCreateDeviceFingerprint(): string {
  if (typeof window === 'undefined') return 'web-browser-default';
  try {
    const existing = window.localStorage.getItem(DEVICE_FP_STORAGE_KEY);
    if (existing !== null && existing.length > 0) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `web-${crypto.randomUUID()}`
        : `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(DEVICE_FP_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'web-browser-fallback';
  }
}

export function getPlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android Mobile Web';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Mobile Web';
  return 'Desktop Web';
}
