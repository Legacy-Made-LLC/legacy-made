/**
 * TanStack Query Client Configuration
 *
 * Configures the QueryClient with appropriate defaults for a mobile app.
 */

import { MutationCache, QueryClient } from '@tanstack/react-query';
import * as Sentry from '@sentry/react-native';

import { ApiClientError } from '@/api/errors';
import { EncryptionNotReadyError } from '@/lib/crypto/saveKey';
import { isEntitlementError } from '@/lib/entitlementHelpers';
import { PlanChangedError } from '@/lib/savePlan';

/**
 * Skip retries for server-confirmed 401/403 errors — these indicate real auth
 * or permission issues that will never succeed on retry.
 *
 * Client-side 401s (e.g. Clerk couldn't refresh a token while offline) have no
 * `originalError` because they never reached the server. These ARE retryable —
 * with `offlineFirst`, TanStack Query will pause retries until network returns,
 * then Clerk can refresh the token and the request succeeds.
 */
function shouldRetry(failureCount: number, error: Error, maxRetries: number): boolean {
  // Plan-limit refusals, including server 403s that mutations translate into
  // QuotaExceededError-style errors, would only be refused again.
  if ((error as { code?: unknown }).code === 'QUOTA_EXCEEDED') {
    return false;
  }
  if (error instanceof ApiClientError && (error.statusCode === 401 || error.statusCode === 403)) {
    // originalError is set only when the server responded with 401/403.
    // No originalError means the client threw before the request was sent
    // (e.g. Clerk token refresh failed due to no network).
    if (error.originalError) {
      return false;
    }
  }
  return failureCount < maxRetries;
}

/**
 * How long a save waits for the plan's key before it gives up: up to 10 more
 * tries, one second apart. Each try runs with the key loaded by then, and
 * sends nothing while there is none.
 * - Covers a new account's first seconds, while its key is being set up.
 * - Covers the moment the key is reloaded after the app was in the background.
 */
const KEY_WAIT_RETRIES = 10;
const KEY_WAIT_DELAY_MS = 1_000;

/**
 * Whether a failed mutation is tried again.
 *
 * @param failureCount - Failures so far, starting at 0 for the first one.
 * @param error - What the last attempt threw.
 * @returns True to try again after `retryDelay`.
 */
export function shouldRetryMutation(failureCount: number, error: Error): boolean {
  if (error instanceof EncryptionNotReadyError) {
    return failureCount < KEY_WAIT_RETRIES;
  }
  // The user moved to another plan; a retry would be refused again.
  if (error instanceof PlanChangedError) return false;
  // Retry mutations once, but skip 401/403
  return shouldRetry(failureCount, error, 1);
}

/**
 * Exponential backoff with special handling for 429 (Too Many Requests).
 *
 * 429s use a longer base delay (10s) since the server's rate-limit window
 * is typically 10–60s. Normal errors use the TanStack default (1s base).
 */
export function retryDelay(failureCount: number, error: Error): number {
  if (error instanceof ApiClientError && error.statusCode === 429) {
    // 10s, 20s, 40s — respects the server's 10s short-window TTL
    return Math.min(10_000 * 2 ** (failureCount - 1), 60_000);
  }
  if (error instanceof EncryptionNotReadyError) {
    return KEY_WAIT_DELAY_MS;
  }
  // Default exponential backoff: 1s, 2s, 4s...
  return Math.min(1_000 * 2 ** (failureCount - 1), 30_000);
}

export function createQueryClient() {
  return new QueryClient({
    mutationCache: new MutationCache({
      onMutate(_variables, mutation) {
        const key = mutation.options.mutationKey;
        Sentry.addBreadcrumb({
          category: "mutation",
          message: `Mutation started${key ? `: ${JSON.stringify(key)}` : ""}`,
          level: "info",
        });
      },
      onError(error, _variables, _context, mutation) {
        const key = mutation.options.mutationKey;
        Sentry.addBreadcrumb({
          category: "mutation",
          message: `Mutation failed${key ? `: ${JSON.stringify(key)}` : ""}`,
          level: "error",
          data: {
            error: error.message,
          },
        });
        // Plan-limit refusals (server 403 or the client-side check) are
        // expected and handled in the UI; they aren't bugs.
        const isPlanLimit =
          isEntitlementError(error) ||
          (error as { code?: unknown }).code === 'QUOTA_EXCEEDED';
        if (!isPlanLimit) Sentry.captureException(error);
      },
    }),
    defaultOptions: {
      queries: {
        // Data considered fresh for 5 minutes
        staleTime: 1000 * 60 * 5,
        // Keep unused data in cache for 10 minutes
        gcTime: 1000 * 60 * 10,
        // Retry failed requests twice, but skip 401/403
        retry: (failureCount, error) => shouldRetry(failureCount, error, 2),
        // Exponential backoff — longer delays for 429s
        retryDelay,
        // Refetch on app focus (configured via focusManager in QueryProvider)
        refetchOnWindowFocus: true,
        // Refetch on network reconnect
        refetchOnReconnect: true,
      },
      mutations: {
        // Fire mutations immediately regardless of detected network state.
        // If the request fails and the device is offline, retries pause until reconnect.
        // If the device actually has internet (false negative), the request just succeeds.
        networkMode: 'offlineFirst',
        // Once for most errors; longer while a save waits for the plan's key
        retry: shouldRetryMutation,
        // Exponential backoff — longer delays for 429s
        retryDelay,
      },
    },
  });
}
