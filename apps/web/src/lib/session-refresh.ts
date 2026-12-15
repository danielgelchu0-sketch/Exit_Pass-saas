import type { AuthSession } from './api-client.ts';

export interface ExecuteWithRefreshInput<T> {
  readonly getLatestSession: () => AuthSession | null;
  readonly onSessionUpdated: (nextSession: AuthSession) => void;
  readonly onRefreshFailed: () => void;
  readonly refreshSession: (currentSession: AuthSession) => Promise<AuthSession>;
  readonly isAuthError: (err: unknown) => boolean;
  readonly isRefreshRejectedError?: ((err: unknown) => boolean) | undefined;
  readonly runRequest: (accessToken: string) => Promise<T>;
}

export interface SessionRefreshCoordinator {
  execute<T>(input: ExecuteWithRefreshInput<T>): Promise<T>;
  reset(): void;
}

/**
 * Coordinates single-flight token refreshes so parallel API calls seeing an
 * expired access token share one rotating refresh request instead of racing,
 * and transient network failures never wipe a student's saved offline session.
 */
export function createSessionRefreshCoordinator(): SessionRefreshCoordinator {
  let inFlightRefresh: {
    readonly sourceAccessToken: string;
    readonly promise: Promise<AuthSession>;
  } | null = null;

  async function obtainFreshSession<T>(
    input: ExecuteWithRefreshInput<T>,
    failedSession: AuthSession,
  ): Promise<AuthSession> {
    const currentLatest = input.getLatestSession();
    if (
      currentLatest !== null &&
      currentLatest.user.id === failedSession.user.id &&
      currentLatest.accessToken !== failedSession.accessToken
    ) {
      return currentLatest;
    }

    if (
      inFlightRefresh !== null &&
      inFlightRefresh.sourceAccessToken === failedSession.accessToken
    ) {
      return inFlightRefresh.promise;
    }

    const promise = input
      .refreshSession(failedSession)
      .then((nextSession) => {
        input.onSessionUpdated(nextSession);
        return nextSession;
      })
      .finally(() => {
        if (inFlightRefresh?.promise === promise) {
          inFlightRefresh = null;
        }
      });

    inFlightRefresh = {
      sourceAccessToken: failedSession.accessToken,
      promise,
    };

    return promise;
  }

  return {
    reset(): void {
      inFlightRefresh = null;
    },

    async execute<T>(input: ExecuteWithRefreshInput<T>): Promise<T> {
      const initialSession = input.getLatestSession();
      if (initialSession === null) {
        input.onRefreshFailed();
        throw new Error('Missing session');
      }

      try {
        return await input.runRequest(initialSession.accessToken);
      } catch (err: unknown) {
        if (!input.isAuthError(err)) {
          throw err;
        }

        let refreshedSession: AuthSession;
        try {
          refreshedSession = await obtainFreshSession(input, initialSession);
        } catch (refreshErr: unknown) {
          const rejected =
            input.isRefreshRejectedError !== undefined
              ? input.isRefreshRejectedError(refreshErr)
              : input.isAuthError(refreshErr);
          if (rejected) {
            input.onRefreshFailed();
            throw new Error('Refresh failed');
          }
          throw refreshErr;
        }

        return input.runRequest(refreshedSession.accessToken);
      }
    },
  };
}
