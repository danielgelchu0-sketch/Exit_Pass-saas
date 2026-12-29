/**
 * Returns `true` when an exam or practice attempt is actively in progress.
 * Used to avoid background SW update checks while an attempt is running (`FR-026`).
 */
export function isExamAttemptActive(input: {
  readonly activeRoute: string;
  readonly activeAttempt: unknown | null;
}): boolean {
  return input.activeRoute === 'exam' || input.activeAttempt !== null;
}

export interface SwRegistrationLike {
  readonly update: () => Promise<unknown>;
}

/**
 * Triggers `registration.update()` only when online and no exam attempt is active.
 */
export async function checkForSwUpdateSafely(input: {
  readonly registration: SwRegistrationLike | undefined;
  readonly isAttemptInProgress: boolean;
  readonly isOnline: boolean;
}): Promise<boolean> {
  if (input.registration === undefined || input.isAttemptInProgress || !input.isOnline) {
    return false;
  }

  await input.registration.update();
  return true;
}
