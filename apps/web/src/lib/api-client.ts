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
  readonly disciplineSelectedAt?: string | null | undefined;
  readonly disciplineSwitchesUsed?: number | undefined;
  readonly institutionId: string | null;
  readonly freeMocksUsed: number;
  readonly dataSaverPref: boolean;
  readonly phone: string;
  readonly email?: string | null | undefined;
  readonly emailVerified?: boolean | undefined;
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
  readonly channel?: 'EMAIL' | undefined;
  readonly destinationHint?: string | undefined;
}

export interface UpdateProfilePayload {
  readonly displayName?: string | null | undefined;
  readonly email?: string | null | undefined;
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
  readonly examYear?: number | null | undefined;
  readonly isFreeEligible: boolean;
  readonly isFreeExit?: boolean | undefined;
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

export type OrderStatus = 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED' | 'DISPUTED';
export type PaymentStatus = 'INITIATED' | 'VERIFIED_PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED';
export type EntitlementStatus = 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'REFUNDED' | 'REVOKED';
export type EntitlementSourceType = 'DIRECT_ORDER' | 'SEAT_REDEMPTION' | 'ADMIN_GRANT';

export interface CatalogProductPrice {
  readonly priceVersionId: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
  readonly effectiveFrom: string;
  readonly effectiveUntil: string | null;
}

export interface CatalogProductItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: 'SEASON_PASS' | 'GROUP_SEAT_PACK';
  readonly disciplineId: string | null;
  readonly examSittingId: string;
  readonly isActive: boolean;
  readonly price: CatalogProductPrice;
}

export interface ExamSittingItem {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly examWindowStart: string;
  readonly examWindowEnd: string;
  readonly passValidFrom: string;
  readonly passValidUntil: string;
  readonly passMarkPercent: number;
  readonly isActive: boolean;
}

export interface BlueprintModuleItem {
  readonly id: string;
  readonly blueprintId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
  readonly questionCount: number;
}

export interface ListBlueprintModulesResponse {
  readonly modules: readonly BlueprintModuleItem[];
}

export interface ListProductsResponse {
  readonly products: readonly CatalogProductItem[];
  readonly sittings: readonly ExamSittingItem[];
}

export interface CreateOrderResponse {
  readonly orderId: string;
  readonly productId: string;
  readonly priceVersionId: string;
  readonly quantity: number;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly taxAmountMinor: number;
  readonly currency: string;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface InitializeChapaResponse {
  readonly txRef: string;
  readonly checkoutUrl: string;
  readonly paymentStatus: PaymentStatus;
}

export interface OrderStatusDetail {
  readonly orderId: string;
  readonly productId: string;
  readonly productName: string;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly currency: string;
  readonly txRef: string | null;
  readonly paymentStatus: PaymentStatus | null;
  readonly entitlementStatus: EntitlementStatus | null;
  readonly entitlementValidUntil: string | null;
  readonly paidAt: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface MyOrderItem {
  readonly orderId: string;
  readonly productId: string;
  readonly productName: string;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly currency: string;
  readonly txRef: string | null;
  readonly paymentStatus: PaymentStatus | null;
  readonly paidAt: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface ListMyOrdersResponse {
  readonly orders: readonly MyOrderItem[];
  readonly nextCursor: string | null;
}

export interface EntitlementItem {
  readonly id: string;
  readonly examSittingId: string;
  readonly examSittingCode: string;
  readonly examSittingLabel: string;
  readonly passMarkPercent: number;
  readonly sourceType: EntitlementSourceType;
  readonly sourceOrderId: string | null;
  readonly status: EntitlementStatus;
  readonly validFrom: string;
  readonly validUntil: string;
}

export interface MyEntitlementsResponse {
  readonly active: readonly EntitlementItem[];
  readonly expired: readonly EntitlementItem[];
  readonly freeMocksRemaining: number;
  readonly freeTutorRemaining: number;
}

export interface OfflinePackManifestItem {
  readonly packId: string;
  readonly packVersion: number;
  readonly sizeBytes: number;
  readonly sha256Checksum: string;
  readonly downloadUrl: string;
}

export interface ListOfflinePacksResponse {
  readonly packs: readonly OfflinePackManifestItem[];
}

export interface IssueOfflinePackLeaseResponse {
  readonly leaseId: string;
  readonly wrappedCek: string;
  readonly expiresAt: string;
  readonly serverUtc: string;
  readonly entitlementValidUntil: string;
}

export type SyncAttemptEventType = 'ATTEMPT_STARTED' | 'RESPONSE_SAVED' | 'ATTEMPT_SUBMITTED';

export interface SyncAttemptEventPayload {
  readonly clientEventId: string;
  readonly attemptId: string;
  readonly eventType: SyncAttemptEventType;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly clientOccurredAt: string;
}

export interface SyncAttemptsPayload {
  readonly deviceId: string;
  readonly events: readonly SyncAttemptEventPayload[];
}

export interface SyncRejectedEvent {
  readonly id: string;
  readonly reason: string;
}

export interface SyncAttemptsResponse {
  readonly ackedIds: readonly string[];
  readonly rejected: readonly SyncRejectedEvent[];
}

export type ReadinessBand = 'NOT_YET' | 'BORDERLINE' | 'ON_TRACK';

export interface ReadinessModuleSummary {
  readonly blueprintModuleId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
  readonly answeredCount: number;
  readonly correctCount: number;
  readonly accuracyPercent: number;
  readonly includesOffline: boolean;
}

export interface WeakModuleSummary extends ReadinessModuleSummary {
  readonly weightedGapPoints: number;
}

export interface ReadinessMeResponse {
  readonly disciplineId: string;
  readonly blueprintId: string;
  readonly band: ReadinessBand;
  readonly minimumSampleMet: boolean;
  readonly completedMocksCount: number;
  readonly totalAnsweredCount: number;
  readonly passMarkPercent: number;
  readonly topWeakModules: readonly WeakModuleSummary[];
  readonly modules: readonly ReadinessModuleSummary[];
  readonly methodSummary: string;
  readonly includesOffline: boolean;
  readonly computedAt: string;
}

export type ReviewStatus =
  'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';

export interface AdminDisciplineItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly amharicName: string | null;
  readonly isLaunched: boolean;
  readonly examQuestionCount: number | null;
  readonly examDurationMinutes: number | null;
  readonly permittedAidsJson: Record<string, boolean | string | number> | null;
  readonly createdAt: string;
}

export interface AdminBlueprintModuleItem {
  readonly id: string;
  readonly blueprintId: string;
  readonly code: string;
  readonly title: string;
  readonly amharicTitle: string | null;
  readonly weightPercent: number;
  readonly sortOrder: number;
}

export interface AdminBlueprintModulePayload {
  readonly code: string;
  readonly title: string;
  readonly amharicTitle?: string | null | undefined;
  readonly weightPercent: number;
  readonly sortOrder?: number | undefined;
}

export interface AdminBlueprintItem {
  readonly id: string;
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly versionNumber: number;
  readonly sourceRef: string;
  readonly reviewStatus: ReviewStatus;
  readonly effectiveFrom: string | null;
  readonly createdAt: string;
  readonly modules: readonly AdminBlueprintModuleItem[];
}

export interface AdminExamSittingItem {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly examWindowStart: string;
  readonly examWindowEnd: string;
  readonly passValidFrom: string;
  readonly passValidUntil: string;
  readonly passMarkPercent: number;
  readonly isActive: boolean;
  readonly createdAt: string;
}

export interface AdminPriceVersionItem {
  readonly id: string;
  readonly productId: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly taxMinor: number;
  readonly isTaxInclusive: boolean;
  readonly effectiveFrom: string;
  readonly effectiveUntil: string | null;
  readonly createdAt: string;
}

export interface AdminProductWithPricesItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: 'SEASON_PASS' | 'GROUP_SEAT_PACK';
  readonly disciplineId: string | null;
  readonly examSittingId: string;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly priceVersions: readonly AdminPriceVersionItem[];
}

export type LicenceStatus = 'UNVERIFIED' | 'ORIGINAL_OWNED' | 'LICENSED_PARTNER' | 'REJECTED';

export interface AdminQuestionOptionItem {
  readonly id: string;
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly bodyRenderedHtml: string | null;
  readonly isCorrect: boolean;
}

export interface AdminQuestionExplanationItem {
  readonly id: string;
  readonly rationaleMarkdown: string;
  readonly rationaleHtml: string | null;
  readonly amharicConceptNotes: string | null;
  readonly amharicReviewStatus: ReviewStatus;
  readonly reviewStatus: ReviewStatus;
}

export interface AdminQuestionItem {
  readonly id: string;
  readonly disciplineId: string;
  readonly blueprintModuleId: string;
  readonly authorId: string;
  readonly versionNumber: number;
  readonly stemMarkdown: string;
  readonly stemRenderedHtml: string | null;
  readonly mediaObjectKey: string | null;
  readonly mediaAltText: string | null;
  readonly provenanceNote: string;
  readonly licenceStatus: LicenceStatus;
  readonly reviewStatus: ReviewStatus;
  readonly publishedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly options: readonly AdminQuestionOptionItem[];
  readonly explanation: AdminQuestionExplanationItem | null;
}

export interface AdminKatexPreviewResponse {
  readonly stemRenderedHtml: string | null;
  readonly options: ReadonlyArray<{
    readonly optionIndex: number;
    readonly bodyRenderedHtml: string;
  }>;
  readonly rationaleHtml: string | null;
}

export interface AdminQuestionOptionPayload {
  readonly optionIndex: number;
  readonly label: string;
  readonly bodyMarkdown: string;
  readonly isCorrect: boolean;
}

export interface AdminQuestionExplanationPayload {
  readonly rationaleMarkdown: string;
  readonly amharicConceptNotes?: string | null | undefined;
}

export interface AdminBulkImportQuestionItem {
  readonly blueprintModuleId?: string | null | undefined;
  readonly moduleCode?: string | null | undefined;
  readonly stemMarkdown: string;
  readonly mediaObjectKey?: string | null | undefined;
  readonly mediaAltText?: string | null | undefined;
  readonly provenanceNote: string;
  readonly licenceStatus: LicenceStatus;
  readonly options: readonly AdminQuestionOptionPayload[];
  readonly explanation: AdminQuestionExplanationPayload;
  readonly publishNow?: boolean | undefined;
}

export interface AdminBulkImportResponse {
  readonly importedCount: number;
  readonly publishedCount: number;
  readonly draftCount: number;
  readonly questions: readonly AdminQuestionItem[];
}

export interface AdminMockExamItemEntry {
  readonly id: string;
  readonly questionId: string;
  readonly sortOrder: number;
  readonly stemMarkdown: string;
  readonly blueprintModuleId: string;
  readonly licenceStatus: LicenceStatus;
  readonly reviewStatus: ReviewStatus;
  readonly versionNumber: number;
}

export interface AdminMockExamItem {
  readonly id: string;
  readonly disciplineId: string;
  readonly disciplineCode: string;
  readonly disciplineName: string;
  readonly blueprintId: string;
  readonly blueprintVersion: number;
  readonly title: string;
  readonly examYear?: number | null | undefined;
  readonly isFreeEligible: boolean;
  readonly durationMinutes: number;
  readonly questionCount: number;
  readonly reviewStatus: ReviewStatus;
  readonly createdAt: string;
  readonly items: readonly AdminMockExamItemEntry[];
}

export interface AdminBuildOfflinePackResponse {
  readonly jobId: string;
  readonly disciplineId: string;
}

export interface AdminOrderSummaryItem {
  readonly orderId: string;
  readonly userId: string;
  readonly customerDisplayName: string | null;
  readonly customerPhone: string | null;
  readonly productId: string;
  readonly productCode: string;
  readonly productName: string;
  readonly status: OrderStatus;
  readonly totalAmountMinor: number;
  readonly taxAmountMinor: number;
  readonly currency: string;
  readonly latestTxRef: string | null;
  readonly latestPaymentStatus: PaymentStatus | null;
  readonly paymentCount: number;
  readonly eventCount: number;
  readonly entitlementStatus: EntitlementStatus | null;
  readonly paidAt: string | null;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface AdminOrderPaymentItem {
  readonly id: string;
  readonly orderId: string;
  readonly provider: 'CHAPA';
  readonly txRef: string;
  readonly providerRef: string | null;
  readonly checkoutUrl: string | null;
  readonly currency: string;
  readonly expectedAmountMinor: number;
  readonly verifiedAmountMinor: number | null;
  readonly paymentChannel: string | null;
  readonly status: PaymentStatus;
  readonly verifiedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminPaymentEventItem {
  readonly id: string;
  readonly paymentId: string | null;
  readonly txRef: string | null;
  readonly eventType: string;
  readonly rawHeadersJson: unknown;
  readonly rawBodyText: string;
  readonly signatureValid: boolean;
  readonly processedAt: string | null;
  readonly processingError: string | null;
  readonly receivedAt: string;
}

export interface AdminOrderEntitlementItem {
  readonly id: string;
  readonly userId: string;
  readonly examSittingId: string;
  readonly examSittingCode: string;
  readonly examSittingLabel: string;
  readonly sourceType: EntitlementSourceType;
  readonly sourceOrderId: string | null;
  readonly status: EntitlementStatus;
  readonly validFrom: string;
  readonly validUntil: string;
  readonly revokedReason: string | null;
  readonly createdAt: string;
}

export interface AdminOrderRefundItem {
  readonly id: string;
  readonly orderId: string;
  readonly refundAmountMinor: number;
  readonly currency: string;
  readonly reason: string;
  readonly providerRefundRef: string | null;
  readonly status: string;
  readonly completedAt: string | null;
  readonly createdAt: string;
}

export interface AdminOrderDetailResponse {
  readonly order: {
    readonly id: string;
    readonly userId: string;
    readonly customerDisplayName: string | null;
    readonly customerPhone: string | null;
    readonly productId: string;
    readonly productCode: string;
    readonly productName: string;
    readonly priceVersionId: string;
    readonly quantity: number;
    readonly currency: string;
    readonly totalAmountMinor: number;
    readonly taxAmountMinor: number;
    readonly status: OrderStatus;
    readonly idempotencyKey: string | null;
    readonly paidAt: string | null;
    readonly expiresAt: string;
    readonly createdAt: string;
    readonly updatedAt: string;
  };
  readonly payments: readonly AdminOrderPaymentItem[];
  readonly paymentEvents: readonly AdminPaymentEventItem[];
  readonly entitlements: readonly AdminOrderEntitlementItem[];
  readonly refunds: readonly AdminOrderRefundItem[];
}

export interface AdminOrderReverifyResponse {
  readonly orderStatus: OrderStatus;
  readonly paymentStatus: PaymentStatus | null;
  readonly verifiedAt: string | null;
  readonly outcome: string;
  readonly txRef: string | null;
}

export type ErrorContext =
  | 'otp-request'
  | 'otp-verify'
  | 'password-login'
  | 'profile'
  | 'catalog'
  | 'exam'
  | 'checkout'
  | 'readiness'
  | 'admin'
  | 'general';

export class ClientRequestError extends Error {
  public readonly status: number | undefined;
  public readonly code: string | undefined;
  public readonly reason: string | undefined;
  public readonly nextSwitchAt: string | undefined;
  public readonly userMessage: string;
  public readonly requiresReauth: boolean;

  public constructor(
    userMessage: string,
    options?: {
      status?: number | undefined;
      code?: string | undefined;
      reason?: string | undefined;
      nextSwitchAt?: string | undefined;
      requiresReauth?: boolean | undefined;
    },
  ) {
    super(userMessage);
    this.name = 'ClientRequestError';
    this.status = options?.status;
    this.code = options?.code;
    this.reason = options?.reason;
    this.nextSwitchAt = options?.nextSwitchAt;
    this.userMessage = userMessage;
    this.requiresReauth = options?.requiresReauth ?? false;
  }
}

/**
 * Translate HTTP statuses and internal API error codes into plain, everyday English.
 * Never exposes raw HTTP status numbers or internal jargon (`ENTITLEMENT_REQUIRED`, etc.).
 */
export const PAYMENT_NOT_LIVE_TITLE = 'Full Exam Access Opening Soon';
export const PAYMENT_NOT_LIVE_MESSAGE =
  "Enjoy your department's Free Exit Mock Exam and Blueprints now! Telebirr, CBE Birr, and bank payments via Chapa are in final verification and will open very soon.";

export function isPaymentNotLiveError(err: unknown): err is ClientRequestError {
  return err instanceof ClientRequestError && err.code === 'PAYMENT_NOT_LIVE_YET';
}

export function toPlainEnglishErrorMessage(
  status: number | undefined,
  code?: string,
  context: ErrorContext = 'general',
): string {
  if (code === 'PAYMENT_NOT_LIVE_YET') {
    return `${PAYMENT_NOT_LIVE_TITLE}: ${PAYMENT_NOT_LIVE_MESSAGE}`;
  }
  if (code === 'ENTITLEMENT_REQUIRED') {
    return 'This exam or practice needs paid access. If you still have a free try, use it. Otherwise, pay once to unlock all exams, Practice Mode, and offline study.';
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
    if (context === 'password-login') {
      return 'Wrong email or password.';
    }
    if (context === 'otp-verify') {
      return 'That code did not match or has expired. Check the 6 digits or request a new code.';
    }
    return 'Please sign in again.';
  }
  if (code === 'FORBIDDEN' || status === 403) {
    if (context === 'otp-verify') {
      return 'This account is already registered on another phone. Only 1 device is allowed per account. Message @Exit_pass on Telegram if you need help.';
    }
    if (context === 'password-login') {
      return 'This account is registered to another phone. Only 1 device is allowed per account.';
    }
    return 'You do not have access to this action right now.';
  }
  if (code === 'NOT_FOUND' || status === 404) {
    if (context === 'readiness') {
      return 'Study topics for your department are not published yet. Please check back soon.';
    }
    return 'We could not find that option. Please refresh the list and try again.';
  }
  if (code === 'VALIDATION_ERROR' || status === 400) {
    if (context === 'otp-request') {
      return 'Enter a valid email address and accept the terms to continue.';
    }
    if (context === 'otp-verify') {
      return 'Enter the 6-digit code you received and a password with at least 8 characters.';
    }
    if (context === 'password-login') {
      return 'Enter your email address and password.';
    }
    if (context === 'profile') {
      return 'Please check your name, department, and university selections and try again.';
    }
    return 'Please check the details you entered and try again.';
  }
  if (code === 'CONFLICT' || status === 409) {
    if (context === 'checkout') {
      return 'This payment order is already finished or expired. Refresh your status or start a new checkout.';
    }
    return 'This action could not be completed right now. Please refresh and try again.';
  }
  if (code === 'SERVICE_UNAVAILABLE' || status === 503) {
    if (context === 'otp-request') {
      return 'We could not send your verification code right now. Please try again in a moment.';
    }
    if (context === 'otp-verify') {
      return 'We could not check your code right now. Please try again in a moment.';
    }
    if (context === 'checkout') {
      return 'Payment service is temporarily busy. Please try again in a moment.';
    }
    return 'Service is temporarily busy. Please try again in a moment.';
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
    readonly email: string;
    readonly consentAccepted: boolean;
    readonly purpose?: 'signup' | 'recover' | 'delete' | undefined;
  }): Promise<OtpRequestResponse>;
  verifySignupEmailOtp(input: {
    readonly challengeId: string;
    readonly code: string;
  }): Promise<{ readonly verified: true }>;
  verifyOtp(input: {
    readonly challengeId: string;
    readonly code: string;
    readonly deviceFingerprint: string;
    readonly platformLabel: string;
    readonly password?: string | undefined;
    readonly transferDevice?: boolean | undefined;
  }): Promise<AuthSession>;
  loginWithPassword(input: {
    readonly email: string;
    readonly password: string;
    readonly deviceFingerprint: string;
    readonly platformLabel: string;
    readonly checkoutOnly?: boolean | undefined;
  }): Promise<AuthSession>;
  refreshTokens(input: {
    readonly refreshToken: string;
    readonly deviceFingerprint: string;
  }): Promise<{ readonly accessToken: string; readonly refreshToken: string }>;
  logout(accessToken: string, refreshToken: string): Promise<void>;
  listDisciplines(launchedOnly?: boolean): Promise<readonly DisciplineItem[]>;
  listInstitutions(type?: InstitutionType): Promise<readonly InstitutionItem[]>;
  updateProfile(accessToken: string, payload: UpdateProfilePayload): Promise<LearnerUser>;
  exportMyData(accessToken: string): Promise<Record<string, unknown>>;
  requestAccountErasure(
    accessToken: string,
    confirmation: string | { readonly confirmationEmail?: string | undefined },
  ): Promise<{ readonly ticketId: string; readonly status: string; readonly erasedAt: string }>;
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
  listProducts(disciplineId?: string): Promise<ListProductsResponse>;
  listBlueprintModules(
    accessToken: string,
    disciplineId: string,
  ): Promise<ListBlueprintModulesResponse>;
  createOrder(
    accessToken: string,
    payload: {
      readonly productId: string;
      readonly quantity?: number | undefined;
      readonly idempotencyKey: string;
    },
  ): Promise<CreateOrderResponse>;
  initializeChapaPayment(
    accessToken: string,
    payload: { readonly orderId: string; readonly returnUrl: string },
  ): Promise<InitializeChapaResponse>;
  getOrderStatus(accessToken: string, orderId: string): Promise<OrderStatusDetail>;
  listMyOrders(
    accessToken: string,
    options?: { readonly limit?: number | undefined; readonly cursor?: string | undefined },
  ): Promise<ListMyOrdersResponse>;
  getMyEntitlements(accessToken: string): Promise<MyEntitlementsResponse>;
  listOfflinePacks(accessToken: string, disciplineId?: string): Promise<ListOfflinePacksResponse>;
  issueOfflinePackLease(
    accessToken: string,
    packId: string,
    deviceId: string,
  ): Promise<IssueOfflinePackLeaseResponse>;
  downloadOfflinePack(accessToken: string, downloadUrl: string): Promise<Uint8Array>;
  syncAttempts(accessToken: string, payload: SyncAttemptsPayload): Promise<SyncAttemptsResponse>;
  getMyReadiness(accessToken: string, disciplineId?: string): Promise<ReadinessMeResponse>;
  adminListDisciplines(accessToken: string): Promise<readonly AdminDisciplineItem[]>;
  adminCreateDiscipline(
    accessToken: string,
    payload: {
      readonly code: string;
      readonly name: string;
      readonly amharicName?: string | null | undefined;
      readonly isLaunched?: boolean | undefined;
      readonly examQuestionCount?: number | null | undefined;
      readonly examDurationMinutes?: number | null | undefined;
    },
  ): Promise<AdminDisciplineItem>;
  adminUpdateDiscipline(
    accessToken: string,
    disciplineId: string,
    payload: {
      readonly name?: string | undefined;
      readonly amharicName?: string | null | undefined;
      readonly isLaunched?: boolean | undefined;
      readonly examQuestionCount?: number | null | undefined;
      readonly examDurationMinutes?: number | null | undefined;
    },
  ): Promise<AdminDisciplineItem>;
  adminListBlueprints(
    accessToken: string,
    disciplineId?: string,
  ): Promise<readonly AdminBlueprintItem[]>;
  adminCreateBlueprint(
    accessToken: string,
    payload: {
      readonly disciplineId: string;
      readonly sourceRef: string;
      readonly reviewStatus?: ReviewStatus | undefined;
      readonly modules: readonly AdminBlueprintModulePayload[];
    },
  ): Promise<AdminBlueprintItem>;
  adminUpdateBlueprint(
    accessToken: string,
    blueprintId: string,
    payload: {
      readonly sourceRef?: string | undefined;
      readonly reviewStatus?: ReviewStatus | undefined;
      readonly modules?: readonly AdminBlueprintModulePayload[] | undefined;
    },
  ): Promise<AdminBlueprintItem>;
  adminListSittings(accessToken: string): Promise<readonly AdminExamSittingItem[]>;
  adminCreateSitting(
    accessToken: string,
    payload: {
      readonly code: string;
      readonly label: string;
      readonly examWindowStart: string;
      readonly examWindowEnd: string;
      readonly passValidFrom: string;
      readonly passValidUntil: string;
      readonly passMarkPercent?: number | undefined;
      readonly isActive?: boolean | undefined;
    },
  ): Promise<AdminExamSittingItem>;
  adminUpdateSitting(
    accessToken: string,
    sittingId: string,
    payload: {
      readonly label?: string | undefined;
      readonly examWindowStart?: string | undefined;
      readonly examWindowEnd?: string | undefined;
      readonly passValidFrom?: string | undefined;
      readonly passValidUntil?: string | undefined;
      readonly passMarkPercent?: number | undefined;
      readonly isActive?: boolean | undefined;
    },
  ): Promise<AdminExamSittingItem>;
  adminListPricing(accessToken: string): Promise<readonly AdminProductWithPricesItem[]>;
  adminCreateProduct(
    accessToken: string,
    payload: {
      readonly code: string;
      readonly name: string;
      readonly disciplineId?: string | null | undefined;
      readonly examSittingId: string;
      readonly isActive?: boolean | undefined;
    },
  ): Promise<AdminProductWithPricesItem>;
  adminUpdateProduct(
    accessToken: string,
    productId: string,
    payload: { readonly name?: string | undefined; readonly isActive?: boolean | undefined },
  ): Promise<AdminProductWithPricesItem>;
  adminCreatePriceVersion(
    accessToken: string,
    payload: {
      readonly productId: string;
      readonly amountMinor: number;
      readonly taxMinor: number;
      readonly isTaxInclusive: boolean;
      readonly effectiveFrom: string;
      readonly effectiveUntil?: string | null | undefined;
    },
  ): Promise<AdminPriceVersionItem>;
  adminListQuestions(
    accessToken: string,
    filter?: {
      readonly disciplineId?: string | undefined;
      readonly blueprintModuleId?: string | undefined;
      readonly reviewStatus?: ReviewStatus | undefined;
      readonly licenceStatus?: LicenceStatus | undefined;
      readonly limit?: number | undefined;
    },
  ): Promise<readonly AdminQuestionItem[]>;
  adminCreateQuestion(
    accessToken: string,
    payload: {
      readonly disciplineId: string;
      readonly blueprintModuleId: string;
      readonly stemMarkdown: string;
      readonly mediaObjectKey?: string | null | undefined;
      readonly mediaAltText?: string | null | undefined;
      readonly provenanceNote: string;
      readonly licenceStatus: LicenceStatus;
      readonly options: readonly AdminQuestionOptionPayload[];
      readonly explanation: AdminQuestionExplanationPayload;
      readonly publishNow?: boolean | undefined;
    },
  ): Promise<AdminQuestionItem>;
  adminUpdateQuestion(
    accessToken: string,
    questionId: string,
    payload: {
      readonly blueprintModuleId?: string | undefined;
      readonly stemMarkdown?: string | undefined;
      readonly mediaObjectKey?: string | null | undefined;
      readonly mediaAltText?: string | null | undefined;
      readonly provenanceNote?: string | undefined;
      readonly licenceStatus?: LicenceStatus | undefined;
      readonly options?: readonly AdminQuestionOptionPayload[] | undefined;
      readonly explanation?: AdminQuestionExplanationPayload | undefined;
    },
  ): Promise<AdminQuestionItem>;
  adminPublishQuestion(accessToken: string, questionId: string): Promise<AdminQuestionItem>;
  adminPreviewQuestionKatex(
    accessToken: string,
    payload: {
      readonly stemMarkdown?: string | undefined;
      readonly options?: ReadonlyArray<{
        readonly optionIndex: number;
        readonly bodyMarkdown: string;
      }>;
      readonly rationaleMarkdown?: string | undefined;
    },
  ): Promise<AdminKatexPreviewResponse>;
  adminBulkImportQuestions(
    accessToken: string,
    payload: {
      readonly disciplineId: string;
      readonly blueprintId?: string | null | undefined;
      readonly publishNow?: boolean | undefined;
      readonly questions: readonly AdminBulkImportQuestionItem[];
    },
  ): Promise<AdminBulkImportResponse>;
  adminListMocks(accessToken: string, disciplineId?: string): Promise<readonly AdminMockExamItem[]>;
  adminCreateMock(
    accessToken: string,
    payload: {
      readonly disciplineId: string;
      readonly blueprintId: string;
      readonly title: string;
      readonly examYear?: number | null | undefined;
      readonly isFreeEligible?: boolean | undefined;
      readonly durationMinutes: number;
      readonly questionIds: readonly string[];
      readonly publishNow?: boolean | undefined;
    },
  ): Promise<AdminMockExamItem>;
  adminUpdateMock(
    accessToken: string,
    mockId: string,
    payload: {
      readonly blueprintId?: string | undefined;
      readonly title?: string | undefined;
      readonly examYear?: number | null | undefined;
      readonly isFreeEligible?: boolean | undefined;
      readonly durationMinutes?: number | undefined;
      readonly questionIds?: readonly string[] | undefined;
    },
  ): Promise<AdminMockExamItem>;
  adminPublishMock(accessToken: string, mockId: string): Promise<AdminMockExamItem>;
  adminBuildOfflinePack(
    accessToken: string,
    disciplineId: string,
  ): Promise<AdminBuildOfflinePackResponse>;
  adminListOrders(
    accessToken: string,
    filters?: {
      readonly q?: string | undefined;
      readonly status?: OrderStatus | undefined;
      readonly limit?: number | undefined;
    },
  ): Promise<readonly AdminOrderSummaryItem[]>;
  adminGetOrderDetail(accessToken: string, orderId: string): Promise<AdminOrderDetailResponse>;
  adminReverifyOrder(accessToken: string, orderId: string): Promise<AdminOrderReverifyResponse>;
}

function resolveDefaultBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env['VITE_API_BASE_URL'] as string | undefined)
      : undefined;
  if (configured !== undefined && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return '';
}

export function resolveApiUrl(path: string, baseUrlOverride?: string): string {
  const baseUrl = (baseUrlOverride ?? resolveDefaultBaseUrl()).replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${normalizedPath}`;
}

interface RawErrorEnvelope {
  readonly error?: {
    readonly code?: string | undefined;
    readonly message?: string | undefined;
    readonly details?: {
      readonly reason?: string | undefined;
      readonly nextSwitchAt?: string | undefined;
    };
  };
}

function mapDetailedAuthReasonMessage(reason: string | undefined): string | null {
  if (reason === 'NO_EXAMS_AVAILABLE') {
    return 'There are no practice exams for your department yet. Full Access will be available when exams are added.';
  }
  if (reason === 'DEVICE_LIMIT_REACHED') {
    return 'This account is already registered on another device. Only 1 device is allowed per account. Tick "Switch my account to this device" below if you changed devices (allowed once every 30 days).';
  }
  if (reason === 'DEVICE_SWITCH_COOLDOWN') {
    return 'You already switched devices recently. For security, an account can only move to a new device once every 30 days.';
  }
  if (reason === 'DEVICE_NOT_BOUND') {
    return 'This account is registered to another device. Only 1 device can stay signed in. Open "Switched device?" to get a 6-digit email code.';
  }
  if (reason === 'PASSWORD_NOT_SET') {
    return 'No password is set on this account yet. Open "Forgot password?" to create one with a 6-digit email code.';
  }
  if (reason === 'ACCOUNT_ALREADY_EXISTS') {
    return 'This email address already has an account. Sign in with your password, or tap "Forgot password?".';
  }
  if (reason === 'EMAIL_ALREADY_REGISTERED') {
    return 'This email address is already linked to another Exit_Pass account. Use a different email address.';
  }
  if (reason === 'SIGNUP_EMAIL_NOT_VERIFIED') {
    return 'Your email verification expired. Request a new code and verify your email again.';
  }
  if (reason === 'ACCOUNT_NOT_FOUND') {
    return 'No account was found for this email address. Tap "Create Account" to sign up.';
  }
  if (reason === 'RECOVERY_EMAIL_MISSING') {
    return 'This email address is not verified yet. Message @Exit_pass on Telegram for help recovering your account.';
  }
  if (reason === 'DISCIPLINE_LOCKED') {
    return 'You have already used your department change. Message @Exit_pass on Telegram if you transferred departments.';
  }
  if (reason === 'DISCIPLINE_MISMATCH') {
    return 'This exam belongs to a different department than your account.';
  }
  return null;
}

export function createApiClient(deps: ApiClientDeps = {}): ExitPassApiClient {
  const baseUrl = (deps.baseUrl ?? resolveDefaultBaseUrl()).replace(/\/+$/, '');
  const fetchImpl = deps.fetchFn ?? fetch;

  async function sendRequestRaw(
    targetUrl: string,
    init: RequestInit,
    context: ErrorContext,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImpl(targetUrl, init);
    } catch {
      throw new ClientRequestError(toPlainEnglishErrorMessage(undefined, undefined, context));
    }

    if (!response.ok) {
      let errorCode: string | undefined;
      let serverMessage: string | undefined;
      let reason: string | undefined;
      let nextSwitchAt: string | undefined;
      try {
        const body = (await response.json()) as RawErrorEnvelope;
        errorCode = body.error?.code;
        serverMessage = body.error?.message;
        reason = body.error?.details?.reason;
        nextSwitchAt = body.error?.details?.nextSwitchAt;
      } catch {
        errorCode = undefined;
        serverMessage = undefined;
        reason = undefined;
        nextSwitchAt = undefined;
      }

      const reasonMessage = mapDetailedAuthReasonMessage(reason);
      const message =
        reasonMessage !== null
          ? reasonMessage
          : context === 'admin' &&
              (response.status === 400 || response.status === 404 || response.status === 409) &&
              typeof serverMessage === 'string' &&
              serverMessage.trim().length > 0
            ? serverMessage
            : toPlainEnglishErrorMessage(response.status, errorCode, context);
      throw new ClientRequestError(message, {
        status: response.status,
        code: errorCode,
        reason,
        nextSwitchAt,
        requiresReauth:
          response.status === 401 && context !== 'otp-verify' && context !== 'password-login',
      });
    }

    return response;
  }

  async function sendRequest(
    path: string,
    init: RequestInit,
    context: ErrorContext,
  ): Promise<Response> {
    return sendRequestRaw(`${baseUrl}${path}`, init, context);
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

    async verifySignupEmailOtp(input): Promise<{ readonly verified: true }> {
      return requestJson<{ readonly verified: true }>(
        '/v1/auth/otp/verify-email',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        },
        'otp-verify',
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

    async loginWithPassword(input): Promise<AuthSession> {
      return requestJson<AuthSession>(
        '/v1/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input),
        },
        'password-login',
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

    async exportMyData(accessToken: string): Promise<Record<string, unknown>> {
      return requestJson<Record<string, unknown>>(
        '/v1/me/export',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'profile',
      );
    },

    async requestAccountErasure(
      accessToken: string,
      confirmation: string | { readonly confirmationEmail?: string | undefined },
    ): Promise<{ readonly ticketId: string; readonly status: string; readonly erasedAt: string }> {
      const body =
        typeof confirmation === 'string'
          ? { confirmationEmail: confirmation.trim().toLowerCase() }
          : confirmation;
      return requestJson<{
        readonly ticketId: string;
        readonly status: string;
        readonly erasedAt: string;
      }>(
        '/v1/me/erasure-request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(body),
        },
        'profile',
      );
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

    async listProducts(disciplineId?: string): Promise<ListProductsResponse> {
      const qs =
        disciplineId !== undefined ? `?disciplineId=${encodeURIComponent(disciplineId)}` : '';
      return requestJson<ListProductsResponse>(
        `/v1/catalog/products${qs}`,
        { method: 'GET' },
        'checkout',
      );
    },

    async listBlueprintModules(
      accessToken: string,
      disciplineId: string,
    ): Promise<ListBlueprintModulesResponse> {
      const qs = `?disciplineId=${encodeURIComponent(disciplineId.trim())}`;
      return requestJson<ListBlueprintModulesResponse>(
        `/v1/catalog/blueprint-modules${qs}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'catalog',
      );
    },

    async createOrder(
      accessToken: string,
      payload: {
        readonly productId: string;
        readonly quantity?: number | undefined;
        readonly idempotencyKey: string;
      },
    ): Promise<CreateOrderResponse> {
      return requestJson<CreateOrderResponse>(
        '/v1/orders',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            'Idempotency-Key': payload.idempotencyKey,
          },
          body: JSON.stringify({
            productId: payload.productId,
            quantity: payload.quantity ?? 1,
          }),
        },
        'checkout',
      );
    },

    async initializeChapaPayment(
      accessToken: string,
      payload: { readonly orderId: string; readonly returnUrl: string },
    ): Promise<InitializeChapaResponse> {
      return requestJson<InitializeChapaResponse>(
        '/v1/payments/chapa/initialize',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(payload),
        },
        'checkout',
      );
    },

    async getOrderStatus(accessToken: string, orderId: string): Promise<OrderStatusDetail> {
      return requestJson<OrderStatusDetail>(
        `/v1/orders/${encodeURIComponent(orderId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'checkout',
      );
    },

    async listMyOrders(
      accessToken: string,
      options?: { readonly limit?: number | undefined; readonly cursor?: string | undefined },
    ): Promise<ListMyOrdersResponse> {
      const params = new URLSearchParams();
      if (options?.limit !== undefined) {
        params.set('limit', String(options.limit));
      }
      if (options?.cursor !== undefined) {
        params.set('cursor', options.cursor);
      }
      const qs = params.toString();
      const suffix = qs.length > 0 ? `?${qs}` : '';
      return requestJson<ListMyOrdersResponse>(
        `/v1/orders/me${suffix}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'checkout',
      );
    },

    async getMyEntitlements(accessToken: string): Promise<MyEntitlementsResponse> {
      return requestJson<MyEntitlementsResponse>(
        '/v1/entitlements/me',
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'general',
      );
    },

    async listOfflinePacks(
      accessToken: string,
      disciplineId?: string,
    ): Promise<ListOfflinePacksResponse> {
      const qs =
        disciplineId !== undefined && disciplineId.trim().length > 0
          ? `?disciplineId=${encodeURIComponent(disciplineId.trim())}`
          : '';
      return requestJson<ListOfflinePacksResponse>(
        `/v1/offline/packs${qs}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'general',
      );
    },

    async issueOfflinePackLease(
      accessToken: string,
      packId: string,
      deviceId: string,
    ): Promise<IssueOfflinePackLeaseResponse> {
      return requestJson<IssueOfflinePackLeaseResponse>(
        `/v1/offline/packs/${encodeURIComponent(packId)}/lease`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ deviceId }),
        },
        'general',
      );
    },

    async downloadOfflinePack(accessToken: string, downloadUrl: string): Promise<Uint8Array> {
      const isAbsolute = downloadUrl.startsWith('http://') || downloadUrl.startsWith('https://');
      const targetUrl = isAbsolute ? downloadUrl : `${baseUrl}${downloadUrl}`;
      const isSameApiOrigin =
        !isAbsolute || (baseUrl.length > 0 && downloadUrl.startsWith(`${baseUrl}/`));
      const headers: Record<string, string> = isSameApiOrigin
        ? { Authorization: `Bearer ${accessToken}` }
        : {};
      const response = await sendRequestRaw(targetUrl, { method: 'GET', headers }, 'general');
      return new Uint8Array(await response.arrayBuffer());
    },

    async syncAttempts(
      accessToken: string,
      payload: SyncAttemptsPayload,
    ): Promise<SyncAttemptsResponse> {
      return requestJson<SyncAttemptsResponse>(
        '/v1/sync/attempts',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(payload),
        },
        'general',
      );
    },

    async getMyReadiness(accessToken: string, disciplineId?: string): Promise<ReadinessMeResponse> {
      const qs =
        disciplineId !== undefined && disciplineId.trim().length > 0
          ? `?disciplineId=${encodeURIComponent(disciplineId.trim())}`
          : '';
      return requestJson<ReadinessMeResponse>(
        `/v1/readiness/me${qs}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        'readiness',
      );
    },

    async adminListDisciplines(accessToken: string): Promise<readonly AdminDisciplineItem[]> {
      const data = await requestJson<{ readonly disciplines: readonly AdminDisciplineItem[] }>(
        '/v1/admin/disciplines',
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
      return data.disciplines;
    },

    async adminCreateDiscipline(accessToken, payload): Promise<AdminDisciplineItem> {
      const data = await requestJson<{ readonly discipline: AdminDisciplineItem }>(
        '/v1/admin/disciplines',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.discipline;
    },

    async adminUpdateDiscipline(accessToken, disciplineId, payload): Promise<AdminDisciplineItem> {
      const data = await requestJson<{ readonly discipline: AdminDisciplineItem }>(
        `/v1/admin/disciplines/${encodeURIComponent(disciplineId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.discipline;
    },

    async adminListBlueprints(
      accessToken: string,
      disciplineId?: string,
    ): Promise<readonly AdminBlueprintItem[]> {
      const qs =
        disciplineId !== undefined && disciplineId.trim().length > 0
          ? `?disciplineId=${encodeURIComponent(disciplineId.trim())}`
          : '';
      const data = await requestJson<{ readonly blueprints: readonly AdminBlueprintItem[] }>(
        `/v1/admin/blueprints${qs}`,
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
      return data.blueprints;
    },

    async adminCreateBlueprint(accessToken, payload): Promise<AdminBlueprintItem> {
      const data = await requestJson<{ readonly blueprint: AdminBlueprintItem }>(
        '/v1/admin/blueprints',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.blueprint;
    },

    async adminUpdateBlueprint(accessToken, blueprintId, payload): Promise<AdminBlueprintItem> {
      const data = await requestJson<{ readonly blueprint: AdminBlueprintItem }>(
        `/v1/admin/blueprints/${encodeURIComponent(blueprintId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.blueprint;
    },

    async adminListSittings(accessToken: string): Promise<readonly AdminExamSittingItem[]> {
      const data = await requestJson<{ readonly sittings: readonly AdminExamSittingItem[] }>(
        '/v1/admin/sittings',
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
      return data.sittings;
    },

    async adminCreateSitting(accessToken, payload): Promise<AdminExamSittingItem> {
      const data = await requestJson<{ readonly sitting: AdminExamSittingItem }>(
        '/v1/admin/sittings',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.sitting;
    },

    async adminUpdateSitting(accessToken, sittingId, payload): Promise<AdminExamSittingItem> {
      const data = await requestJson<{ readonly sitting: AdminExamSittingItem }>(
        `/v1/admin/sittings/${encodeURIComponent(sittingId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.sitting;
    },

    async adminListPricing(accessToken: string): Promise<readonly AdminProductWithPricesItem[]> {
      const data = await requestJson<{ readonly products: readonly AdminProductWithPricesItem[] }>(
        '/v1/admin/pricing',
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
      return data.products;
    },

    async adminCreateProduct(accessToken, payload): Promise<AdminProductWithPricesItem> {
      const data = await requestJson<{ readonly product: AdminProductWithPricesItem }>(
        '/v1/admin/products',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.product;
    },

    async adminUpdateProduct(
      accessToken: string,
      productId: string,
      payload: { readonly name?: string | undefined; readonly isActive?: boolean | undefined },
    ): Promise<AdminProductWithPricesItem> {
      const data = await requestJson<{ readonly product: AdminProductWithPricesItem }>(
        `/v1/admin/products/${encodeURIComponent(productId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.product;
    },

    async adminCreatePriceVersion(accessToken, payload): Promise<AdminPriceVersionItem> {
      const data = await requestJson<{ readonly priceVersion: AdminPriceVersionItem }>(
        '/v1/admin/pricing',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.priceVersion;
    },

    async adminListQuestions(accessToken, filter): Promise<readonly AdminQuestionItem[]> {
      const params = new URLSearchParams();
      if (filter?.disciplineId) params.set('disciplineId', filter.disciplineId);
      if (filter?.blueprintModuleId) params.set('blueprintModuleId', filter.blueprintModuleId);
      if (filter?.reviewStatus) params.set('reviewStatus', filter.reviewStatus);
      if (filter?.licenceStatus) params.set('licenceStatus', filter.licenceStatus);
      if (filter?.limit !== undefined) params.set('limit', String(filter.limit));
      const qs = params.toString();
      const data = await requestJson<{ readonly questions: readonly AdminQuestionItem[] }>(
        `/v1/admin/questions${qs ? `?${qs}` : ''}`,
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
      return data.questions;
    },

    async adminCreateQuestion(accessToken, payload): Promise<AdminQuestionItem> {
      const data = await requestJson<{ readonly question: AdminQuestionItem }>(
        '/v1/admin/questions',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.question;
    },

    async adminUpdateQuestion(accessToken, questionId, payload): Promise<AdminQuestionItem> {
      const data = await requestJson<{ readonly question: AdminQuestionItem }>(
        `/v1/admin/questions/${encodeURIComponent(questionId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.question;
    },

    async adminPublishQuestion(accessToken, questionId): Promise<AdminQuestionItem> {
      const data = await requestJson<{ readonly question: AdminQuestionItem }>(
        `/v1/admin/questions/${encodeURIComponent(questionId)}/publish`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({}),
        },
        'admin',
      );
      return data.question;
    },

    async adminPreviewQuestionKatex(accessToken, payload): Promise<AdminKatexPreviewResponse> {
      return requestJson<AdminKatexPreviewResponse>(
        '/v1/admin/questions/preview-katex',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
    },

    async adminBulkImportQuestions(accessToken, payload): Promise<AdminBulkImportResponse> {
      return requestJson<AdminBulkImportResponse>(
        '/v1/admin/questions/import',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
    },

    async adminListMocks(accessToken, disciplineId): Promise<readonly AdminMockExamItem[]> {
      const qs = disciplineId ? `?disciplineId=${encodeURIComponent(disciplineId)}` : '';
      const data = await requestJson<{ readonly mocks: readonly AdminMockExamItem[] }>(
        `/v1/admin/mocks${qs}`,
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
      return data.mocks;
    },

    async adminCreateMock(accessToken, payload): Promise<AdminMockExamItem> {
      const data = await requestJson<{ readonly mock: AdminMockExamItem }>(
        '/v1/admin/mocks',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.mock;
    },

    async adminUpdateMock(accessToken, mockId, payload): Promise<AdminMockExamItem> {
      const data = await requestJson<{ readonly mock: AdminMockExamItem }>(
        `/v1/admin/mocks/${encodeURIComponent(mockId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify(payload),
        },
        'admin',
      );
      return data.mock;
    },

    async adminPublishMock(accessToken, mockId): Promise<AdminMockExamItem> {
      const data = await requestJson<{ readonly mock: AdminMockExamItem }>(
        `/v1/admin/mocks/${encodeURIComponent(mockId)}/publish`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({}),
        },
        'admin',
      );
      return data.mock;
    },

    async adminBuildOfflinePack(
      accessToken: string,
      disciplineId: string,
    ): Promise<AdminBuildOfflinePackResponse> {
      return requestJson<AdminBuildOfflinePackResponse>(
        '/v1/admin/offline-packs/build',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ disciplineId }),
        },
        'admin',
      );
    },

    async adminListOrders(
      accessToken: string,
      filters?: {
        readonly q?: string | undefined;
        readonly status?: OrderStatus | undefined;
        readonly limit?: number | undefined;
      },
    ): Promise<readonly AdminOrderSummaryItem[]> {
      const params = new URLSearchParams();
      if (filters?.q !== undefined && filters.q.trim().length > 0) {
        params.set('q', filters.q.trim());
      }
      if (filters?.status !== undefined) {
        params.set('status', filters.status);
      }
      if (filters?.limit !== undefined) {
        params.set('limit', String(filters.limit));
      }
      const qs = params.toString();
      const suffix = qs.length > 0 ? `?${qs}` : '';
      const data = await requestJson<{ readonly orders: readonly AdminOrderSummaryItem[] }>(
        `/v1/admin/orders${suffix}`,
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
      return data.orders;
    },

    async adminGetOrderDetail(
      accessToken: string,
      orderId: string,
    ): Promise<AdminOrderDetailResponse> {
      return requestJson<AdminOrderDetailResponse>(
        `/v1/admin/orders/${encodeURIComponent(orderId)}`,
        { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } },
        'admin',
      );
    },

    async adminReverifyOrder(
      accessToken: string,
      orderId: string,
    ): Promise<AdminOrderReverifyResponse> {
      return requestJson<AdminOrderReverifyResponse>(
        `/v1/admin/orders/${encodeURIComponent(orderId)}/reverify`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({}),
        },
        'admin',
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

/**
 * Mirrors the device fingerprint into IndexedDB (and restores it into localStorage if cleared
 * separately) so returning password login stays reliable across partial storage sweeps.
 */
export async function syncDeviceFingerprintBackup(): Promise<string> {
  const current = getOrCreateDeviceFingerprint();
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return current;
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => false);
    }

    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('exitpass_device_meta_v1', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('kv')) {
          req.result.createObjectStore('kv');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    const backedUp = await new Promise<string | undefined>((resolve) => {
      const tx = db.transaction('kv', 'readonly');
      const getReq = tx.objectStore('kv').get('device_fp');
      getReq.onsuccess = () => {
        resolve(
          typeof getReq.result === 'string' && getReq.result.length > 0 ? getReq.result : undefined,
        );
      };
      getReq.onerror = () => resolve(undefined);
    });

    if (backedUp !== undefined && window.localStorage.getItem(DEVICE_FP_STORAGE_KEY) !== backedUp) {
      window.localStorage.setItem(DEVICE_FP_STORAGE_KEY, backedUp);
      db.close();
      return backedUp;
    }

    if (backedUp === undefined && current !== 'web-browser-fallback') {
      await new Promise<void>((resolve) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(current, 'device_fp');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    db.close();
    return backedUp ?? current;
  } catch {
    return current;
  }
}

export function getPlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android Mobile Web';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Mobile Web';
  return 'Desktop Web';
}

/**
 * Decode `deviceId` from the learner's JWT access token claims (client-side metadata only;
 * server always verifies JWT signature authoritatively).
 */
export function decodeAccessTokenDeviceId(accessToken: string): string | null {
  const parts = accessToken.split('.');
  const payloadSegment = parts[1];
  if (parts.length !== 3 || payloadSegment === undefined || payloadSegment.length === 0) {
    return null;
  }
  try {
    const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as { readonly deviceId?: unknown };
    if (typeof parsed.deviceId === 'string' && parsed.deviceId.trim().length > 0) {
      return parsed.deviceId.trim();
    }
    return null;
  } catch {
    return null;
  }
}

async function requestStandaloneJson(
  path: string,
  init?: RequestInit,
  context: ErrorContext = 'admin',
  fetchImpl: typeof fetch = fetch,
  baseUrlOverride?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(resolveApiUrl(path, baseUrlOverride), init);
  } catch {
    throw new ClientRequestError(toPlainEnglishErrorMessage(undefined, undefined, context));
  }

  if (!response.ok) {
    let errorCode: string | undefined;
    let serverMessage: string | undefined;
    try {
      const body = (await response.json()) as RawErrorEnvelope;
      errorCode = body.error?.code;
      serverMessage = body.error?.message;
    } catch {
      errorCode = undefined;
      serverMessage = undefined;
    }

    const message =
      typeof serverMessage === 'string' && serverMessage.trim().length > 0
        ? serverMessage
        : toPlainEnglishErrorMessage(response.status, errorCode, context);
    throw new ClientRequestError(message, {
      status: response.status,
      code: errorCode,
      requiresReauth: response.status === 401,
    });
  }

  try {
    return (await response.json()) as unknown;
  } catch {
    throw new ClientRequestError(
      'Received an invalid response from the API server. Please check API routing.',
      { status: response.status },
    );
  }
}

export async function getPaymentConfig(): Promise<unknown> {
  return requestStandaloneJson('/v1/payments/config', undefined, 'checkout');
}

export async function redeemSeatCode(accessToken: string, code: string): Promise<unknown> {
  return requestStandaloneJson(
    '/v1/payments/redeem-code',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ code }),
    },
    'checkout',
  );
}

export async function submitManualPayment(
  accessToken: string,
  payload: { disciplineId?: string; method: 'TELEBIRR' | 'CBE'; transactionRef: string; amountEtb: number },
): Promise<unknown> {
  return requestStandaloneJson(
    '/v1/payments/manual-submit',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    },
    'checkout',
  );
}

export interface AdminPaymentStats {
  readonly totalLearners: number;
  readonly activePaidPasses: number;
  readonly pendingManualPayments: number;
  readonly totalExamAttempts: number;
}

export async function getAdminPaymentStats(accessToken: string): Promise<AdminPaymentStats> {
  return requestStandaloneJson(
    '/v1/admin/payments/stats',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    'admin',
  ) as Promise<AdminPaymentStats>;
}

export async function listPendingManualPayments(accessToken: string): Promise<unknown> {
  return requestStandaloneJson(
    '/v1/admin/payments/pending',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    'admin',
  );
}

export async function approveManualPayment(accessToken: string, paymentId: string): Promise<unknown> {
  return requestStandaloneJson(
    `/v1/admin/payments/${paymentId}/approve`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    'admin',
  );
}

export async function rejectManualPayment(accessToken: string, paymentId: string, reason?: string): Promise<unknown> {
  return requestStandaloneJson(
    `/v1/admin/payments/${paymentId}/reject`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ reason }),
    },
    'admin',
  );
}

export async function generateSeatCodes(
  accessToken: string,
  payload: { count: number; disciplineId?: string; expiresInDays?: number },
): Promise<unknown> {
  return requestStandaloneJson(
    '/v1/admin/seat-codes/generate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    },
    'admin',
  );
}
