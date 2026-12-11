/**
 * Query Key Factory
 *
 * Centralized query key definitions for type-safe, consistent cache management.
 * Using a factory pattern makes it easy to invalidate related queries.
 */

export const queryKeys = {
  entries: {
    // All entries for a plan
    all: (planId: string) => ['entries', planId] as const,
    // Entries filtered by taskKey
    byTaskKey: (planId: string, taskKey: string) => ['entries', planId, taskKey] as const,
    // Single entry detail
    single: (planId: string, entryId: string) => ['entries', planId, 'detail', entryId] as const,
    // Entry counts for dashboard
    counts: (planId: string) => ['entries', planId, 'counts'] as const,
  },
  plan: {
    // Everything about the user's plans (use for invalidation)
    all: () => ['plan'] as const,
    // The owned-plans list, whoever it was fetched for (use for invalidation)
    owned: () => ['plan', 'owned'] as const,
    // The plans one user owns. The user id is part of the key so a list
    // fetched for one account is never read as another account's.
    ownedBy: (userId: string | null | undefined) =>
      ['plan', 'owned', userId ?? null] as const,
    // The deleted-plans list, whoever it was fetched for (use for invalidation)
    deleted: () => ['plan', 'deleted'] as const,
    // The plans one user deleted that can still be restored
    deletedBy: (userId: string | null | undefined) =>
      ['plan', 'deleted', userId ?? null] as const,
  },
  files: {
    // Files for a specific entry
    byEntry: (entryId: string) => ['files', 'entry', entryId] as const,
    // Files for a specific wish
    byWish: (wishId: string) => ['files', 'wish', wishId] as const,
    // Files for a specific message
    byMessage: (messageId: string) => ['files', 'message', messageId] as const,
    // Single file detail
    single: (fileId: string) => ['files', 'detail', fileId] as const,
  },
  entitlements: {
    // All entitlements queries (use for invalidation to refresh both current + plan)
    all: () => ['entitlements'] as const,
    // Current user's entitlements
    current: () => ['entitlements', 'current'] as const,
    // Entitlements for a specific plan (plan owner's entitlements)
    forPlan: (planId: string) => ['entitlements', 'plan', planId] as const,
  },
  // Free/Individual limits for the paywall. Outside 'entitlements' so a
  // purchase's entitlement invalidation doesn't refetch them.
  tierSummaries: () => ['tier-summaries'] as const,
  wishes: {
    // All wishes for a plan
    all: (planId: string) => ['wishes', planId] as const,
    // Wishes filtered by taskKey
    byTaskKey: (planId: string, taskKey: string) => ['wishes', planId, taskKey] as const,
    // Single wish detail
    single: (planId: string, wishId: string) => ['wishes', planId, 'detail', wishId] as const,
    // Wish counts for dashboard
    counts: (planId: string) => ['wishes', planId, 'counts'] as const,
  },
  messages: {
    // All messages for a plan
    all: (planId: string) => ['messages', planId] as const,
    // Messages filtered by taskKey
    byTaskKey: (planId: string, taskKey: string) => ['messages', planId, taskKey] as const,
    // Single message detail
    single: (planId: string, messageId: string) => ['messages', planId, 'detail', messageId] as const,
    // Message counts for dashboard
    counts: (planId: string) => ['messages', planId, 'counts'] as const,
  },
  progress: {
    // All progress records for a plan
    all: (planId: string) => ['progress', planId] as const,
    // Single progress record by taskKey
    byKey: (planId: string, key: string) => ['progress', planId, key] as const,
  },
  trustedContacts: {
    // All trusted contacts for a plan
    all: (planId: string) => ['trustedContacts', planId] as const,
    // Single trusted contact detail
    single: (planId: string, contactId: string) =>
      ['trustedContacts', planId, 'detail', contactId] as const,
  },
  sharedPlans: {
    // The shared-plans list, whoever it was fetched for (use for invalidation)
    all: () => ['sharedPlans'] as const,
    // The plans shared with one user. The user id is part of the key so a
    // list fetched for one account is never read as another account's, even
    // when a request answers after that account has signed out.
    forUser: (userId: string | null | undefined) =>
      ['sharedPlans', userId ?? null] as const,
  },
  preferences: {
    // Current user's notification preferences
    current: () => ['preferences'] as const,
  },
  crypto: {
    all: () => ['crypto'] as const,
    hasKeys: (userId: string) => ['crypto', 'hasKeys', userId] as const,
    // Every owned-plan DEK held in memory (use for removal on background)
    planDeks: (userId: string) => ['crypto', 'planDek', userId] as const,
    // The DEK of one plan the user owns
    planDek: (userId: string, planId: string) =>
      ['crypto', 'planDek', userId, planId] as const,
    // Whether this device holds each owned plan's key (no key is cached)
    planKeysOnDevice: (userId: string) =>
      ['crypto', 'planKeyOnDevice', userId] as const,
    planKeyOnDevice: (userId: string, planId: string) =>
      ['crypto', 'planKeyOnDevice', userId, planId] as const,
    keyVersion: (userId: string) => ['crypto', 'keyVersion', userId] as const,
    e2eeStatus: (planId: string) => ['crypto', 'e2eeStatus', planId] as const,
    // Backup status across the given owned plans (invalidate with backupStatusAll)
    backupStatusAll: () => ['crypto', 'backupStatus'] as const,
    backupStatus: (planIds: string[]) =>
      ['crypto', 'backupStatus', ...planIds] as const,
    sharedDEK: (planId: string, ownerId: string) =>
      ['crypto', 'sharedDEK', planId, ownerId] as const,
    serverKeys: (userId: string) => ['crypto', 'serverKeys', userId] as const,
    /** All device keys (including inactive) for the device management UI */
    deviceKeys: (userId: string) => ['crypto', 'deviceKeys', userId] as const,
    recoveryEvents: () => ['crypto', 'recoveryEvents'] as const,
  },
} as const;

/**
 * Mutation keys. A mutation gets one when its progress is read from the
 * mutation cache (useMutationState) by more than one mounted component, or
 * when it must stay with the plan it started for (planContent).
 */
export const mutationKeys = {
  crypto: {
    // A change to one plan's Legacy Made recovery (escrow) switch
    planEscrow: (planId: string) => ['crypto', 'planEscrow', planId] as const,
  },
  /**
   * A save or delete of a plan's content (entries, wishes, messages).
   *
   * The plan is in the key so a save still running when another plan is
   * opened keeps the plan it started for. TanStack Query gives a pending
   * mutation its hook's latest options (the other plan's id and key) unless
   * the mutation key changed; with a changed key it leaves the pending one
   * alone.
   *
   * @param planId - The plan on screen when the hook renders.
   * @param action - Which save this is, e.g. "wishes.create". It only labels
   *   the mutation in Sentry breadcrumbs.
   */
  planContent: (planId: string | null | undefined, action: string) =>
    ['planContent', planId ?? null, action] as const,
} as const;
