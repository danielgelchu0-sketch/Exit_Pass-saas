import type { Logger } from 'pino';
import { AppError } from '@exit-pass/shared';
import type { AuthenticatedUserView } from '../auth/auth-repository.ts';
import { createSlidingWindowRateLimiter, type VerifyRateLimiter } from '../auth/rate-limiter.ts';
import type { ProfileRepository, UpdateLearnerProfileData } from './profile-repository.ts';

export const DEFAULT_PROFILE_RATE_LIMIT_PER_MIN = 30;
export const DEFAULT_PROFILE_RATE_WINDOW_SEC = 60;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface UpdateProfileInput {
  readonly userId: string;
  readonly displayName?: string | null | undefined;
  readonly disciplineId?: string | undefined;
  readonly institutionId?: string | undefined;
  readonly dataSaverPref?: boolean | undefined;
}

export interface UpdateProfileResult {
  readonly user: AuthenticatedUserView;
}

export interface ProfileService {
  updateProfile(input: UpdateProfileInput): Promise<UpdateProfileResult>;
}

export interface ProfileServiceDeps {
  readonly repository: ProfileRepository;
  readonly userRateLimiter?: VerifyRateLimiter | undefined;
  readonly now?: (() => Date) | undefined;
  readonly logger?: Logger | undefined;
}

export function createProfileService(deps: ProfileServiceDeps): ProfileService {
  const nowFn = deps.now ?? ((): Date => new Date());
  const userRateLimiter =
    deps.userRateLimiter ??
    createSlidingWindowRateLimiter({
      maxRequests: DEFAULT_PROFILE_RATE_LIMIT_PER_MIN,
      windowSec: DEFAULT_PROFILE_RATE_WINDOW_SEC,
    });

  return {
    async updateProfile(input: UpdateProfileInput): Promise<UpdateProfileResult> {
      if (
        input.displayName === undefined &&
        input.disciplineId === undefined &&
        input.institutionId === undefined &&
        input.dataSaverPref === undefined
      ) {
        throw new AppError('VALIDATION_ERROR', 'At least one profile field must be provided');
      }

      const rateCheck = userRateLimiter.consume(input.userId, nowFn());
      if (!rateCheck.allowed) {
        throw new AppError('RATE_LIMITED', 'Too many profile updates; please wait and try again', {
          retryAfterSec: rateCheck.retryAfterSec,
        });
      }

      let normalizedDisplayName: string | null | undefined;
      if (input.displayName !== undefined) {
        if (input.displayName === null) {
          normalizedDisplayName = null;
        } else {
          const trimmed = input.displayName.trim();
          if (trimmed.length === 0 || trimmed.length > 120) {
            throw new AppError('VALIDATION_ERROR', 'displayName must be 1 to 120 characters');
          }
          normalizedDisplayName = trimmed;
        }
      }

      let normalizedDisciplineId: string | undefined;
      if (input.disciplineId !== undefined) {
        const trimmed = input.disciplineId.trim();
        if (!UUID_PATTERN.test(trimmed)) {
          throw new AppError('VALIDATION_ERROR', 'Invalid disciplineId format');
        }
        const discipline = await deps.repository.findDisciplineById(trimmed);
        if (discipline === null) {
          throw new AppError('NOT_FOUND', 'Discipline not found');
        }
        if (!discipline.isLaunched) {
          throw new AppError('VALIDATION_ERROR', 'Selected discipline is not active yet');
        }
        normalizedDisciplineId = discipline.id;
      }

      let normalizedInstitutionId: string | undefined;
      if (input.institutionId !== undefined) {
        const trimmed = input.institutionId.trim();
        if (!UUID_PATTERN.test(trimmed)) {
          throw new AppError('VALIDATION_ERROR', 'Invalid institutionId format');
        }
        const institution = await deps.repository.findInstitutionById(trimmed);
        if (institution === null) {
          throw new AppError('NOT_FOUND', 'Institution not found');
        }
        if (!institution.isActive) {
          throw new AppError('VALIDATION_ERROR', 'Selected institution is not active');
        }
        normalizedInstitutionId = institution.id;
      }

      const updateData: UpdateLearnerProfileData = {
        ...(normalizedDisplayName !== undefined ? { displayName: normalizedDisplayName } : {}),
        ...(normalizedDisciplineId !== undefined ? { disciplineId: normalizedDisciplineId } : {}),
        ...(normalizedInstitutionId !== undefined
          ? { institutionId: normalizedInstitutionId }
          : {}),
        ...(input.dataSaverPref !== undefined ? { dataSaverPref: input.dataSaverPref } : {}),
      };

      const user = await deps.repository.updateLearnerProfile(input.userId, updateData);

      deps.logger?.info(
        {
          event: 'learner_profile_updated',
          userId: user.id,
          hasDiscipline: user.disciplineId !== null,
          hasInstitution: user.institutionId !== null,
          dataSaverPref: user.dataSaverPref,
        },
        'learner_profile_updated',
      );

      return { user };
    },
  };
}
