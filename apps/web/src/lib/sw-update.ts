export interface SwUpdatePromptVisibilityInput {
  readonly needRefresh: boolean;
  readonly isAttemptInProgress: boolean;
  readonly isDismissed: boolean;
}

export interface ApplySwUpdateInput {
  readonly needRefresh: boolean;
  readonly isAttemptInProgress: boolean;
  readonly isApplying: boolean;
  readonly updateServiceWorker: (reloadPage?: boolean) => Promise<void>;
}

/**
 * Returns `true` when an exam or practice attempt is actively in progress.
 * Used as a strict guard to defer SW update prompts and reloads (`FR-026`).
 */
export function isExamAttemptActive(input: {
  readonly activeRoute: string;
  readonly activeAttempt: unknown | null;
}): boolean {
  return input.activeRoute === 'exam' || input.activeAttempt !== null;
}

/**
 * Update banner is shown only when a waiting SW update exists, the user has not
 * dismissed the current update notice, and no exam attempt is in progress.
 */
export function shouldShowSwUpdatePrompt(input: SwUpdatePromptVisibilityInput): boolean {
  return input.needRefresh && !input.isAttemptInProgress && !input.isDismissed;
}

/**
 * Returns `true` only when applying a SW update cannot interrupt an active attempt
 * and an update is not already in flight.
 */
export function canApplySwUpdate(input: {
  readonly needRefresh: boolean;
  readonly isAttemptInProgress: boolean;
  readonly isApplying: boolean;
}): boolean {
  return input.needRefresh && !input.isAttemptInProgress && !input.isApplying;
}

/**
 * Decides whether a SW `controlling` / `onNeedReload` event is allowed to reload
 * the current window. Strictly blocks reloads while an exam attempt is active
 * (e.g. if another tab triggered skipWaiting).
 */
export function shouldReloadOnControlling(isAttemptInProgress: boolean): boolean {
  return !isAttemptInProgress;
}

/**
 * Safely triggers `updateServiceWorker(true)` only outside active exam attempts.
 * Returns `true` if the update trigger ran, `false` if deferred/blocked.
 */
export async function applySwUpdateSafely(input: ApplySwUpdateInput): Promise<boolean> {
  if (
    !canApplySwUpdate({
      needRefresh: input.needRefresh,
      isAttemptInProgress: input.isAttemptInProgress,
      isApplying: input.isApplying,
    })
  ) {
    return false;
  }

  await input.updateServiceWorker(true);
  return true;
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
