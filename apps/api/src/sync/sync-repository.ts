import type { AttemptMode, Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '@exit-pass/shared';
import { updateMasterySnapshotsForAttempt } from '../readiness/mastery-updater.ts';

export const OFFLINE_SYNC_GRACE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;
export const MAX_TIME_SPENT_SECONDS = 86_400;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SyncAttemptEventType = 'ATTEMPT_STARTED' | 'RESPONSE_SAVED' | 'ATTEMPT_SUBMITTED';

export interface SyncAttemptEventInput {
  readonly clientEventId: string;
  readonly attemptId: string;
  readonly eventType: SyncAttemptEventType;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly clientOccurredAt: Date;
}

export interface SyncAttemptsRepoInput {
  readonly userId: string;
  readonly deviceId: string;
  readonly events: readonly SyncAttemptEventInput[];
  readonly now: Date;
}

export interface SyncRejectedEvent {
  readonly id: string;
  readonly reason: string;
}

export interface SyncAttemptsRepoResult {
  readonly ackedIds: readonly string[];
  readonly rejected: readonly SyncRejectedEvent[];
}

export interface SyncRepository {
  syncAttemptEvents(input: SyncAttemptsRepoInput): Promise<SyncAttemptsRepoResult>;
}

type SyncTx = Pick<
  Prisma.TransactionClient,
  | 'user'
  | 'device'
  | 'entitlement'
  | 'discipline'
  | 'mockExam'
  | 'mockExamItem'
  | 'question'
  | 'questionOption'
  | 'attempt'
  | 'attemptResponse'
  | 'attemptEvent'
  | 'masterySnapshot'
>;

const PUBLISHED_VERIFIED_QUESTION_FILTER = {
  reviewStatus: 'PUBLISHED' as const,
  licenceStatus: { in: ['ORIGINAL_OWNED' as const, 'LICENSED_PARTNER' as const] },
};

const EVENT_TYPE_PRIORITY: Readonly<Record<SyncAttemptEventType, number>> = {
  ATTEMPT_STARTED: 0,
  RESPONSE_SAVED: 1,
  ATTEMPT_SUBMITTED: 2,
};

function asOptionalUuid(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed : undefined;
}

function asOptionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : new Date(parsed);
}

function asAttemptMode(value: unknown): AttemptMode | undefined {
  return value === 'TIMED' || value === 'TUTOR' ? value : undefined;
}

function asSubmittedStatus(value: unknown): 'SUBMITTED' | 'EXPIRED_SUBMITTED' {
  return value === 'EXPIRED_SUBMITTED' ? 'EXPIRED_SUBMITTED' : 'SUBMITTED';
}

function asUuidArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && UUID_PATTERN.test(item.trim())) {
      unique.add(item.trim());
    }
  }
  return Array.from(unique);
}

function isEntitlementGraceEligible(input: {
  readonly entitlements: readonly {
    readonly status: string;
    readonly validFrom: Date;
    readonly validUntil: Date;
  }[];
  readonly attemptStartedAt: Date;
  readonly now: Date;
}): { readonly eligible: true } | { readonly eligible: false; readonly reason: string } {
  const { entitlements, attemptStartedAt, now } = input;
  let sawGraceExpired = false;

  for (const ent of entitlements) {
    const withinSyncGrace =
      now.getTime() <= ent.validUntil.getTime() + OFFLINE_SYNC_GRACE_WINDOW_MS;
    if (!withinSyncGrace) {
      sawGraceExpired = true;
      continue;
    }

    const startedAfterFrom =
      attemptStartedAt.getTime() >= ent.validFrom.getTime() - CLOCK_SKEW_TOLERANCE_MS;
    const startedBeforeUntil = attemptStartedAt.getTime() <= ent.validUntil.getTime();
    if (startedAfterFrom && startedBeforeUntil) {
      return { eligible: true };
    }
  }

  if (sawGraceExpired) {
    return { eligible: false, reason: 'SYNC_GRACE_EXPIRED' };
  }
  return { eligible: false, reason: 'OUTSIDE_ENTITLEMENT_WINDOW' };
}

function resolveAttemptStartedAt(
  existingStartedAt: Date | null,
  events: readonly SyncAttemptEventInput[],
): Date {
  for (const event of events) {
    if (event.eventType === 'ATTEMPT_STARTED') {
      const payloadStarted = asOptionalDate(event.payload['startedAt']);
      return payloadStarted ?? event.clientOccurredAt;
    }
  }

  if (existingStartedAt !== null) {
    return existingStartedAt;
  }

  let earliest = events[0]?.clientOccurredAt ?? new Date(0);
  for (const event of events) {
    if (event.clientOccurredAt.getTime() < earliest.getTime()) {
      earliest = event.clientOccurredAt;
    }
  }
  return earliest;
}

async function scoreOfflineAttemptInTx(
  tx: SyncTx,
  input: {
    readonly attemptId: string;
    readonly mockExamId: string | null;
    readonly status: 'SUBMITTED' | 'EXPIRED_SUBMITTED';
    readonly submittedAt: Date;
  },
): Promise<void> {
  const scoreTotal =
    input.mockExamId !== null
      ? await tx.mockExamItem.count({
          where: {
            mockExamId: input.mockExamId,
            question: PUBLISHED_VERIFIED_QUESTION_FILTER,
          },
        })
      : await tx.attemptResponse.count({
          where: {
            attemptId: input.attemptId,
            question: PUBLISHED_VERIFIED_QUESTION_FILTER,
          },
        });

  const savedResponses = await tx.attemptResponse.findMany({
    where: { attemptId: input.attemptId },
    select: {
      id: true,
      questionId: true,
      selectedOptionId: true,
    },
  });

  const selectedOptionIds = savedResponses
    .map((resp) => resp.selectedOptionId)
    .filter((id): id is string => id !== null);

  const options =
    selectedOptionIds.length > 0
      ? await tx.questionOption.findMany({
          where: { id: { in: selectedOptionIds } },
          select: { id: true, questionId: true, isCorrect: true },
        })
      : [];
  const optionById = new Map(options.map((opt) => [opt.id, opt]));

  const correctResponseIds: string[] = [];
  const incorrectResponseIds: string[] = [];

  for (const resp of savedResponses) {
    if (resp.selectedOptionId === null) {
      incorrectResponseIds.push(resp.id);
      continue;
    }
    const matched = optionById.get(resp.selectedOptionId);
    if (matched !== undefined && matched.questionId === resp.questionId && matched.isCorrect) {
      correctResponseIds.push(resp.id);
    } else {
      incorrectResponseIds.push(resp.id);
    }
  }

  if (correctResponseIds.length > 0) {
    await tx.attemptResponse.updateMany({
      where: { id: { in: correctResponseIds } },
      data: { isCorrect: true },
    });
  }
  if (incorrectResponseIds.length > 0) {
    await tx.attemptResponse.updateMany({
      where: { id: { in: incorrectResponseIds } },
      data: { isCorrect: false },
    });
  }

  const scoreCorrect = correctResponseIds.length;
  const scorePercent = scoreTotal > 0 ? Math.round((scoreCorrect * 100) / scoreTotal) : 0;

  await tx.attempt.update({
    where: { id: input.attemptId },
    data: {
      status: input.status,
      verificationStatus: 'UNVERIFIED_OFFLINE',
      submittedAt: input.submittedAt,
      scoreCorrect,
      scoreTotal,
      scorePercent,
    },
  });
}

function extractQuestionIdFromPayloadJson(payloadJson: Prisma.JsonValue): string | null {
  if (typeof payloadJson !== 'object' || payloadJson === null || Array.isArray(payloadJson)) {
    return null;
  }
  const raw = (payloadJson as Record<string, unknown>)['questionId'];
  return typeof raw === 'string' ? raw : null;
}

/**
 * Prisma-backed offline sync repository enforcing `(device_id, client_event_id)` deduplication,
 * out-of-order attempt/response reconciliation, 24h post-expiry sync grace (`EC-05`), and
 * `UNVERIFIED_OFFLINE` authoritative scoring.
 */
export function createPrismaSyncRepository(
  prisma: Pick<PrismaClient, '$transaction'>,
): SyncRepository {
  return {
    async syncAttemptEvents(input: SyncAttemptsRepoInput): Promise<SyncAttemptsRepoResult> {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: { id: true, status: true, disciplineId: true },
        });
        if (user === null) {
          throw new AppError('NOT_FOUND', 'User not found');
        }
        if (user.status !== 'ACTIVE') {
          throw new AppError('FORBIDDEN', 'Account is suspended or unavailable');
        }

        const device = await tx.device.findUnique({
          where: { id: input.deviceId },
          select: { id: true, userId: true, revokedAt: true },
        });
        if (device === null || device.userId !== user.id || device.revokedAt !== null) {
          throw new AppError('FORBIDDEN', 'Device is not authorized for this account');
        }

        if (input.events.length === 0) {
          return { ackedIds: [], rejected: [] };
        }

        const ackedSet = new Set<string>();
        const rejectedList: SyncRejectedEvent[] = [];

        const uniqueBatchEvents: SyncAttemptEventInput[] = [];
        const seenInBatch = new Set<string>();
        for (const event of input.events) {
          if (seenInBatch.has(event.clientEventId)) {
            continue;
          }
          seenInBatch.add(event.clientEventId);
          uniqueBatchEvents.push(event);
        }

        const existingEventRows = await tx.attemptEvent.findMany({
          where: {
            deviceId: input.deviceId,
            clientEventId: { in: uniqueBatchEvents.map((e) => e.clientEventId) },
          },
          select: { clientEventId: true },
        });
        const alreadyPersistedEventIds = new Set(existingEventRows.map((r) => r.clientEventId));

        const newEvents: SyncAttemptEventInput[] = [];
        for (const event of uniqueBatchEvents) {
          if (alreadyPersistedEventIds.has(event.clientEventId)) {
            ackedSet.add(event.clientEventId);
          } else {
            newEvents.push(event);
          }
        }

        if (newEvents.length === 0) {
          return {
            ackedIds: Array.from(ackedSet),
            rejected: rejectedList,
          };
        }

        // Expire elapsed ACTIVE entitlements against server UTC before checking 24h sync grace.
        await tx.entitlement.updateMany({
          where: {
            userId: user.id,
            status: 'ACTIVE',
            validUntil: { lte: input.now },
          },
          data: { status: 'EXPIRED' },
        });

        const entitlements = await tx.entitlement.findMany({
          where: {
            userId: user.id,
            status: { in: ['ACTIVE', 'EXPIRED'] },
          },
          orderBy: [{ validUntil: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            status: true,
            validFrom: true,
            validUntil: true,
          },
        });

        if (entitlements.length === 0) {
          throw new AppError(
            'ENTITLEMENT_REQUIRED',
            'An active Season Pass is required to sync offline attempts',
          );
        }

        const eventsByAttempt = new Map<string, SyncAttemptEventInput[]>();
        for (const event of newEvents) {
          const list = eventsByAttempt.get(event.attemptId);
          if (list === undefined) {
            eventsByAttempt.set(event.attemptId, [event]);
          } else {
            list.push(event);
          }
        }

        const attemptIds = Array.from(eventsByAttempt.keys());
        const existingAttempts = await tx.attempt.findMany({
          where: { id: { in: attemptIds } },
          select: {
            id: true,
            userId: true,
            disciplineId: true,
            mockExamId: true,
            mode: true,
            status: true,
            verificationStatus: true,
            startedAt: true,
            expiresAt: true,
            submittedAt: true,
          },
        });
        const existingAttemptById = new Map(existingAttempts.map((a) => [a.id, a]));

        for (const [attemptId, attemptEvents] of eventsByAttempt.entries()) {
          const existingAttempt = existingAttemptById.get(attemptId) ?? null;
          if (existingAttempt !== null && existingAttempt.userId !== user.id) {
            for (const event of attemptEvents) {
              rejectedList.push({ id: event.clientEventId, reason: 'ATTEMPT_FORBIDDEN' });
            }
            continue;
          }
          if (
            existingAttempt !== null &&
            existingAttempt.verificationStatus === 'VERIFIED_ONLINE'
          ) {
            for (const event of attemptEvents) {
              rejectedList.push({
                id: event.clientEventId,
                reason: 'ONLINE_ATTEMPT_CANNOT_SYNC_OFFLINE',
              });
            }
            continue;
          }

          const attemptStartedAt = resolveAttemptStartedAt(
            existingAttempt?.startedAt ?? null,
            attemptEvents,
          );
          const entitlementCheck = isEntitlementGraceEligible({
            entitlements,
            attemptStartedAt,
            now: input.now,
          });
          if (!entitlementCheck.eligible) {
            for (const event of attemptEvents) {
              rejectedList.push({ id: event.clientEventId, reason: entitlementCheck.reason });
            }
            continue;
          }

          const sortedEvents = [...attemptEvents].sort((a, b) => {
            const pDiff = EVENT_TYPE_PRIORITY[a.eventType] - EVENT_TYPE_PRIORITY[b.eventType];
            if (pDiff !== 0) return pDiff;
            return a.clientOccurredAt.getTime() - b.clientOccurredAt.getTime();
          });

          // Load prior RESPONSE_SAVED events for this attempt to guard against out-of-order stale updates.
          const priorResponseEvents = await tx.attemptEvent.findMany({
            where: {
              attemptId,
              eventType: 'RESPONSE_SAVED',
            },
            select: {
              payloadJson: true,
              clientOccurredAt: true,
            },
          });
          const latestResponseTimeByQuestionId = new Map<string, number>();
          for (const prev of priorResponseEvents) {
            const qid = extractQuestionIdFromPayloadJson(prev.payloadJson);
            if (qid === null) continue;
            const t = prev.clientOccurredAt.getTime();
            const currentMax = latestResponseTimeByQuestionId.get(qid);
            if (currentMax === undefined || t > currentMax) {
              latestResponseTimeByQuestionId.set(qid, t);
            }
          }

          let currentAttempt = existingAttempt;
          const eventsToPersist: {
            readonly attemptId: string;
            readonly deviceId: string;
            readonly clientEventId: string;
            readonly eventType: string;
            readonly payloadJson: Prisma.InputJsonValue;
            readonly clientOccurredAt: Date;
          }[] = [];

          let shouldRescore = false;
          let finalStatus: 'SUBMITTED' | 'EXPIRED_SUBMITTED' | null =
            currentAttempt !== null &&
            (currentAttempt.status === 'SUBMITTED' || currentAttempt.status === 'EXPIRED_SUBMITTED')
              ? currentAttempt.status
              : null;
          let finalSubmittedAt: Date | null = currentAttempt?.submittedAt ?? null;

          for (const event of sortedEvents) {
            if (event.eventType === 'ATTEMPT_STARTED') {
              const mode = asAttemptMode(event.payload['mode']) ?? 'TIMED';
              const rawMockExamId = asOptionalUuid(event.payload['mockExamId']);
              const rawDisciplineId = asOptionalUuid(event.payload['disciplineId']);
              const startedAt =
                asOptionalDate(event.payload['startedAt']) ?? event.clientOccurredAt;
              const expiresAt = asOptionalDate(event.payload['expiresAt']) ?? null;
              const questionIds = asUuidArray(event.payload['questionIds']);

              let resolvedMockExamId: string | null = null;
              let resolvedDisciplineId: string | null =
                rawDisciplineId ?? currentAttempt?.disciplineId ?? user.disciplineId;

              if (rawMockExamId !== undefined && rawMockExamId !== null) {
                const mockExam = await tx.mockExam.findUnique({
                  where: { id: rawMockExamId },
                  select: { id: true, disciplineId: true },
                });
                if (mockExam === null) {
                  rejectedList.push({ id: event.clientEventId, reason: 'MOCK_EXAM_NOT_FOUND' });
                  continue;
                }
                resolvedMockExamId = mockExam.id;
                resolvedDisciplineId = mockExam.disciplineId;
              }

              if (resolvedDisciplineId === null) {
                rejectedList.push({ id: event.clientEventId, reason: 'INVALID_ATTEMPT_PAYLOAD' });
                continue;
              }

              const discipline = await tx.discipline.findUnique({
                where: { id: resolvedDisciplineId },
                select: { id: true },
              });
              if (discipline === null) {
                rejectedList.push({ id: event.clientEventId, reason: 'DISCIPLINE_NOT_FOUND' });
                continue;
              }

              if (currentAttempt === null) {
                await tx.attempt.createMany({
                  data: [
                    {
                      id: attemptId,
                      userId: user.id,
                      disciplineId: discipline.id,
                      mockExamId: resolvedMockExamId,
                      mode,
                      status: 'IN_PROGRESS',
                      verificationStatus: 'UNVERIFIED_OFFLINE',
                      isFreeQuotaCounted: false,
                      startedAt,
                      expiresAt,
                    },
                  ],
                  skipDuplicates: true,
                });
                currentAttempt = {
                  id: attemptId,
                  userId: user.id,
                  disciplineId: discipline.id,
                  mockExamId: resolvedMockExamId,
                  mode,
                  status: 'IN_PROGRESS',
                  verificationStatus: 'UNVERIFIED_OFFLINE',
                  startedAt,
                  expiresAt,
                  submittedAt: null,
                };
              } else {
                await tx.attempt.update({
                  where: { id: attemptId },
                  data: {
                    disciplineId: discipline.id,
                    mockExamId: resolvedMockExamId,
                    mode,
                    verificationStatus: 'UNVERIFIED_OFFLINE',
                    startedAt,
                    expiresAt,
                  },
                });
                currentAttempt = {
                  ...currentAttempt,
                  disciplineId: discipline.id,
                  mockExamId: resolvedMockExamId,
                  mode,
                  verificationStatus: 'UNVERIFIED_OFFLINE',
                  startedAt,
                  expiresAt,
                };
                if (finalStatus !== null) {
                  shouldRescore = true;
                }
              }

              if (resolvedMockExamId === null && questionIds.length > 0) {
                const validQuestions = await tx.question.findMany({
                  where: {
                    id: { in: [...questionIds] },
                    ...PUBLISHED_VERIFIED_QUESTION_FILTER,
                  },
                  select: { id: true, versionNumber: true },
                });
                if (validQuestions.length > 0) {
                  await tx.attemptResponse.createMany({
                    data: validQuestions.map((q) => ({
                      attemptId,
                      questionId: q.id,
                      questionVersion: q.versionNumber,
                      selectedOptionId: null,
                      isFlagged: false,
                      timeSpentSeconds: 0,
                    })),
                    skipDuplicates: true,
                  });
                }
              }

              eventsToPersist.push({
                attemptId,
                deviceId: input.deviceId,
                clientEventId: event.clientEventId,
                eventType: event.eventType,
                payloadJson: event.payload as Prisma.InputJsonValue,
                clientOccurredAt: event.clientOccurredAt,
              });
              ackedSet.add(event.clientEventId);
              continue;
            }

            if (event.eventType === 'RESPONSE_SAVED') {
              const questionId = asOptionalUuid(event.payload['questionId']);
              if (questionId === undefined || questionId === null) {
                rejectedList.push({ id: event.clientEventId, reason: 'INVALID_RESPONSE_PAYLOAD' });
                continue;
              }

              const rawSelectedOptionId = event.payload['selectedOptionId'];
              const selectedOptionId =
                rawSelectedOptionId === undefined || rawSelectedOptionId === null
                  ? null
                  : asOptionalUuid(rawSelectedOptionId);
              if (selectedOptionId === undefined) {
                rejectedList.push({ id: event.clientEventId, reason: 'INVALID_OPTION' });
                continue;
              }

              const rawIsFlagged = event.payload['isFlagged'];
              const isFlagged = typeof rawIsFlagged === 'boolean' ? rawIsFlagged : false;

              const rawTimeSpent = event.payload['timeSpentSeconds'];
              const timeSpentSeconds =
                typeof rawTimeSpent === 'number' &&
                Number.isInteger(rawTimeSpent) &&
                rawTimeSpent >= 0 &&
                rawTimeSpent <= MAX_TIME_SPENT_SECONDS
                  ? rawTimeSpent
                  : 0;

              const rawQuestionVersion = event.payload['questionVersion'];
              const requestedVersion =
                typeof rawQuestionVersion === 'number' &&
                Number.isInteger(rawQuestionVersion) &&
                rawQuestionVersion > 0
                  ? rawQuestionVersion
                  : null;

              const question = await tx.question.findUnique({
                where: { id: questionId },
                select: {
                  id: true,
                  disciplineId: true,
                  versionNumber: true,
                },
              });
              if (question === null) {
                rejectedList.push({ id: event.clientEventId, reason: 'QUESTION_NOT_FOUND' });
                continue;
              }

              if (selectedOptionId !== null) {
                const option = await tx.questionOption.findUnique({
                  where: { id: selectedOptionId },
                  select: { id: true, questionId: true },
                });
                if (option === null || option.questionId !== question.id) {
                  rejectedList.push({ id: event.clientEventId, reason: 'INVALID_OPTION' });
                  continue;
                }
              }

              if (currentAttempt === null) {
                await tx.attempt.createMany({
                  data: [
                    {
                      id: attemptId,
                      userId: user.id,
                      disciplineId: question.disciplineId,
                      mockExamId: null,
                      mode: 'TIMED',
                      status: 'IN_PROGRESS',
                      verificationStatus: 'UNVERIFIED_OFFLINE',
                      isFreeQuotaCounted: false,
                      startedAt: attemptStartedAt,
                      expiresAt: null,
                    },
                  ],
                  skipDuplicates: true,
                });
                currentAttempt = {
                  id: attemptId,
                  userId: user.id,
                  disciplineId: question.disciplineId,
                  mockExamId: null,
                  mode: 'TIMED',
                  status: 'IN_PROGRESS',
                  verificationStatus: 'UNVERIFIED_OFFLINE',
                  startedAt: attemptStartedAt,
                  expiresAt: null,
                  submittedAt: null,
                };
              }

              const occurredMs = event.clientOccurredAt.getTime();
              const latestSeenMs = latestResponseTimeByQuestionId.get(question.id);
              const withinSubmitWindow =
                finalSubmittedAt === null || occurredMs <= finalSubmittedAt.getTime();
              const isLatestResponse = latestSeenMs === undefined || occurredMs >= latestSeenMs;

              if (withinSubmitWindow && isLatestResponse) {
                latestResponseTimeByQuestionId.set(question.id, occurredMs);
                const questionVersion = requestedVersion ?? question.versionNumber;
                await tx.attemptResponse.upsert({
                  where: {
                    attemptId_questionId: {
                      attemptId,
                      questionId: question.id,
                    },
                  },
                  create: {
                    attemptId,
                    questionId: question.id,
                    questionVersion,
                    selectedOptionId,
                    isFlagged,
                    timeSpentSeconds,
                  },
                  update: {
                    questionVersion,
                    selectedOptionId,
                    isFlagged,
                    timeSpentSeconds,
                  },
                });
                if (finalStatus !== null) {
                  shouldRescore = true;
                }
              }

              eventsToPersist.push({
                attemptId,
                deviceId: input.deviceId,
                clientEventId: event.clientEventId,
                eventType: event.eventType,
                payloadJson: event.payload as Prisma.InputJsonValue,
                clientOccurredAt: event.clientOccurredAt,
              });
              ackedSet.add(event.clientEventId);
              continue;
            }

            // ATTEMPT_SUBMITTED
            const targetStatus = asSubmittedStatus(event.payload['status']);
            const submittedAt =
              asOptionalDate(event.payload['submittedAt']) ?? event.clientOccurredAt;

            if (currentAttempt === null) {
              if (user.disciplineId === null) {
                rejectedList.push({ id: event.clientEventId, reason: 'INVALID_ATTEMPT_PAYLOAD' });
                continue;
              }
              await tx.attempt.createMany({
                data: [
                  {
                    id: attemptId,
                    userId: user.id,
                    disciplineId: user.disciplineId,
                    mockExamId: null,
                    mode: 'TIMED',
                    status: 'IN_PROGRESS',
                    verificationStatus: 'UNVERIFIED_OFFLINE',
                    isFreeQuotaCounted: false,
                    startedAt: attemptStartedAt,
                    expiresAt: null,
                  },
                ],
                skipDuplicates: true,
              });
              currentAttempt = {
                id: attemptId,
                userId: user.id,
                disciplineId: user.disciplineId,
                mockExamId: null,
                mode: 'TIMED',
                status: 'IN_PROGRESS',
                verificationStatus: 'UNVERIFIED_OFFLINE',
                startedAt: attemptStartedAt,
                expiresAt: null,
                submittedAt: null,
              };
            }

            finalStatus = targetStatus;
            finalSubmittedAt = submittedAt;
            shouldRescore = true;

            eventsToPersist.push({
              attemptId,
              deviceId: input.deviceId,
              clientEventId: event.clientEventId,
              eventType: event.eventType,
              payloadJson: event.payload as Prisma.InputJsonValue,
              clientOccurredAt: event.clientOccurredAt,
            });
            ackedSet.add(event.clientEventId);
          }

          if (eventsToPersist.length > 0) {
            await tx.attemptEvent.createMany({
              data: eventsToPersist,
              skipDuplicates: true,
            });
          }

          if (shouldRescore && currentAttempt !== null && finalStatus !== null) {
            await scoreOfflineAttemptInTx(tx, {
              attemptId,
              mockExamId: currentAttempt.mockExamId,
              status: finalStatus,
              submittedAt: finalSubmittedAt ?? input.now,
            });
            await updateMasterySnapshotsForAttempt(tx, {
              userId: user.id,
              attemptId,
            });
          }
        }

        return {
          ackedIds: Array.from(ackedSet),
          rejected: rejectedList,
        };
      });
    },
  };
}
