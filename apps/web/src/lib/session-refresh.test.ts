import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthSession } from './api-client.ts';
import { createSessionRefreshCoordinator } from './session-refresh.ts';

function makeSession(accessToken: string, refreshToken: string): AuthSession {
  return {
    accessToken,
    refreshToken,
    user: {
      id: 'user-1',
      phone: '+251938890630',
      role: 'LEARNER',
      status: 'ACTIVE',
      displayName: null,
      disciplineId: 'disc-1',
      institutionId: null,
      dataSaverPref: false,
      freeMocksUsed: 0,
    },
  };
}

class Auth401Error extends Error {}
class NetworkOfflineError extends Error {}

test('createSessionRefreshCoordinator deduplicates concurrent refreshes with rotating tokens', async () => {
  const coordinator = createSessionRefreshCoordinator();
  let currentSession: AuthSession | null = makeSession('access-old', 'refresh-1');
  let refreshCallCount = 0;
  let refreshFailureCount = 0;

  const callWithRefresh = (label: string): Promise<string> =>
    coordinator.execute({
      getLatestSession: () => currentSession,
      onSessionUpdated: (next) => {
        currentSession = next;
      },
      onRefreshFailed: () => {
        refreshFailureCount += 1;
        currentSession = null;
      },
      refreshSession: async (failed) => {
        refreshCallCount += 1;
        assert.equal(failed.refreshToken, 'refresh-1');
        await new Promise((resolve) => setTimeout(resolve, 15));
        return makeSession('access-new', 'refresh-2');
      },
      isAuthError: (err) => err instanceof Auth401Error,
      runRequest: async (token) => {
        if (token === 'access-old') {
          throw new Auth401Error('expired');
        }
        return `${label}:${token}`;
      },
    });

  const [first, second] = await Promise.all([
    callWithRefresh('mocks'),
    callWithRefresh('readiness'),
  ]);

  assert.equal(first, 'mocks:access-new');
  assert.equal(second, 'readiness:access-new');
  assert.equal(refreshCallCount, 1);
  assert.equal(refreshFailureCount, 0);
  assert.equal(currentSession?.accessToken, 'access-new');
});

test('createSessionRefreshCoordinator reuses newly rotated session when a second 401 arrives slightly later', async () => {
  const coordinator = createSessionRefreshCoordinator();
  let currentSession: AuthSession | null = makeSession('access-old', 'refresh-1');
  let refreshCallCount = 0;

  let triggerDelayedFailure!: () => void;
  const delayedGate = new Promise<void>((resolve) => {
    triggerDelayedFailure = resolve;
  });

  const firstPromise = coordinator.execute({
    getLatestSession: () => currentSession,
    onSessionUpdated: (next) => {
      currentSession = next;
    },
    onRefreshFailed: () => {
      currentSession = null;
    },
    refreshSession: async () => {
      refreshCallCount += 1;
      return makeSession('access-new', 'refresh-2');
    },
    isAuthError: (err) => err instanceof Auth401Error,
    runRequest: async (token) => {
      if (token === 'access-old') throw new Auth401Error('expired');
      return `first:${token}`;
    },
  });

  const secondPromise = coordinator.execute({
    getLatestSession: () => currentSession,
    onSessionUpdated: (next) => {
      currentSession = next;
    },
    onRefreshFailed: () => {
      currentSession = null;
    },
    refreshSession: async () => {
      refreshCallCount += 1;
      return makeSession('should-not-happen', 'refresh-invalid');
    },
    isAuthError: (err) => err instanceof Auth401Error,
    runRequest: async (token) => {
      if (token === 'access-old') {
        await delayedGate;
        throw new Auth401Error('late-401');
      }
      return `second:${token}`;
    },
  });

  const firstResult = await firstPromise;
  assert.equal(firstResult, 'first:access-new');

  triggerDelayedFailure();
  const secondResult = await secondPromise;
  assert.equal(secondResult, 'second:access-new');
  assert.equal(refreshCallCount, 1);
});

test('createSessionRefreshCoordinator keeps saved session intact on transient network failure during refresh', async () => {
  const coordinator = createSessionRefreshCoordinator();
  let currentSession: AuthSession | null = makeSession('access-old', 'refresh-1');
  let clearedSession = false;

  await assert.rejects(
    async () =>
      coordinator.execute({
        getLatestSession: () => currentSession,
        onSessionUpdated: (next) => {
          currentSession = next;
        },
        onRefreshFailed: () => {
          clearedSession = true;
          currentSession = null;
        },
        refreshSession: async () => {
          throw new NetworkOfflineError('network offline');
        },
        isAuthError: (err) => err instanceof Auth401Error,
        isRefreshRejectedError: (err) => err instanceof Auth401Error,
        runRequest: async () => {
          throw new Auth401Error('expired');
        },
      }),
    (err: unknown) => err instanceof NetworkOfflineError,
  );

  assert.equal(clearedSession, false);
  assert.notEqual(currentSession, null);
});
