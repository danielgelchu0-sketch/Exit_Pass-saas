import type { ExamAttemptMode } from './api-client.ts';
import type { OfflineStudySnapshot } from './offline-study.ts';

export interface ResolveAttemptLaunchInput {
  readonly isOnline: boolean;
  readonly offlineSnapshot: Pick<OfflineStudySnapshot, 'hasPack' | 'guard' | 'unlocked'> | null;
  readonly mode: ExamAttemptMode;
  readonly mockExamId?: string | undefined;
  readonly blueprintModuleId?: string | undefined;
}

export type AttemptLaunchRoute =
  | { readonly target: 'online' }
  | {
      readonly target: 'offline';
      readonly mode: ExamAttemptMode;
      readonly mockExamId?: string | undefined;
      readonly blueprintModuleId?: string | undefined;
    }
  | {
      readonly target: 'unavailable';
      readonly message: string;
    };

/**
 * Resolves whether launching a mock exam or practice session should call the
 * online API or launch seamlessly from an unlocked local offline study pack.
 */
export function decideAttemptLaunchRoute(input: ResolveAttemptLaunchInput): AttemptLaunchRoute {
  if (input.isOnline) {
    return { target: 'online' };
  }

  const unlocked = input.offlineSnapshot?.unlocked ?? null;
  if (unlocked !== null) {
    if (
      input.mockExamId !== undefined &&
      !unlocked.mockExams.some((mock) => mock.id === input.mockExamId)
    ) {
      return {
        target: 'unavailable',
        message:
          'This exam is not in your saved offline study pack yet. Connect to the internet to update your pack, or use Study Offline above.',
      };
    }

    return {
      target: 'offline',
      mode: input.mode,
      ...(input.mockExamId !== undefined ? { mockExamId: input.mockExamId } : {}),
      ...(input.blueprintModuleId !== undefined && input.blueprintModuleId.length > 0
        ? { blueprintModuleId: input.blueprintModuleId }
        : {}),
    };
  }

  if (
    input.offlineSnapshot?.hasPack === true &&
    !input.offlineSnapshot.guard.allowed &&
    input.offlineSnapshot.guard.userMessage !== null
  ) {
    return {
      target: 'unavailable',
      message: input.offlineSnapshot.guard.userMessage,
    };
  }

  return {
    target: 'unavailable',
    message: 'Connect to the internet or download your offline study pack to study offline.',
  };
}
