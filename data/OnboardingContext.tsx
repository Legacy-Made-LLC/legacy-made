import { useAuth } from "@clerk/expo";
import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { PlanRelationship } from "@/api/types";
import { buildPendingContact, buildPlanIntent } from "@/components/onboarding/onboardingPath";
import { useGlobalStorageValue, useKeyValue } from "@/contexts/KeyValueContext";
import { logger } from "@/lib/logger";
import {
  clearPendingContact,
  getHeldPendingContact,
  holdPendingContact,
  pendingContactFor,
  subscribeToPendingContact,
} from "@/lib/pendingContact";
import {
  claimStoredPlanIntent,
  PENDING_PLAN_INTENT_KEY,
  planIntentAtSignUp,
  readStoredPlanIntent,
  serializePlanIntent,
  takesContactAlong,
} from "@/lib/planIntent";
import { signedInUserChange } from "@/lib/signedInUser";

const ONBOARDING_COMPLETE_KEY = "legacy_made_onboarding_complete";

export interface PendingContact {
  firstName: string;
  lastName: string;
  relationship: string;
  phone?: string;
  email?: string;
  /**
   * "backup" when a caregiver said they take the lead themselves and named
   * the person who steps in if they can't. Left out for the lead contact.
   */
  role?: "lead" | "backup";
}

/**
 * The answer to "What brought you here?", kept until the user has signed in.
 * - "self": the user wants their own plan.
 * - "other": the user is helping someone; `forName` is that person's first
 *   name.
 * - "invited": the user came to accept an invitation and wants no plan.
 */
export type PlanIntent =
  | { planningFor: "self" }
  | {
      planningFor: "other";
      forName: string;
      forRelationship: PlanRelationship;
    }
  | { planningFor: "invited" };

/** Which way through onboarding the user chose on "What brought you here?". */
export type PlanningFor = PlanIntent["planningFor"];

/** A caregiver's answer to "Who takes the lead?". */
export type LeadChoice = "me" | "someone_else";

interface OnboardingContextType {
  // Onboarding completion state
  hasCompletedInitialOnboarding: boolean;
  setHasCompletedInitialOnboarding: (value: boolean) => void;
  isOnboardingStateLoaded: boolean;

  // The contact typed in onboarding, waiting to be saved on the plan
  // onboarding creates. Null for any account other than the one it was typed
  // for. Held outside this provider (see lib/pendingContact): the provider
  // is remounted at sign-in.
  pendingContact: PendingContact | null;
  /** Drop a contact that is waiting to be saved, whoever it is for. */
  clearPendingContact: () => void;
  /**
   * Call when a new account has just been created, before its session starts.
   * Hands it the contact typed in onboarding, if there is one.
   * - Nothing is handed over unless onboarding also asked for a plan: the
   *   contact belongs on that plan and no other. Someone who went on to
   *   accept an invitation has dropped the plan answer by then.
   * - Someone who tapped "Sign in" and then signed up after all gets their
   *   plan answer back (see setAsidePlanAnswers).
   * @param userId the account that was just created
   */
  handOverContact: (userId: string) => void;

  // Who the first plan is for, for the code that runs after authentication.
  // Set while the account creation screen is showing; null for someone who
  // signs in to an existing account. Also kept in device storage for a short
  // while (see lib/planIntent), so it survives a restart between creating
  // the account and creating the plan.
  pendingPlanIntent: PlanIntent | null;
  setPendingPlanIntent: (intent: PlanIntent | null) => void;
  clearPendingPlanIntent: () => void;
  /**
   * Call when "Sign in" is tapped in onboarding. An existing account gets no
   * plan and no contact from these answers, but a new one still can: they are
   * put aside, in memory only, until handOverContact asks for them. Setting
   * or clearing the pending plan answer forgets them.
   */
  setAsidePlanAnswers: () => void;
  /**
   * Id of the signed-in user the pending plan answer belongs to; null while
   * nobody has claimed it (it is given while signed out). Only that user
   * may use the answer: see isPlanIntentUsableBy in lib/planIntent.
   */
  pendingPlanIntentUserId: string | null;
  /**
   * Call with the signed-in user before the pending plan answer is used.
   * - Unclaimed: it becomes theirs, in memory and in device storage.
   * - Another user's: it is dropped, with the pending contact.
   * - Theirs already, or no answer: nothing happens.
   * @param userId the signed-in user's id
   */
  claimPendingPlanIntent: (userId: string) => void;
  /**
   * Call when a plan was created some other way than from the onboarding
   * answer. While that answer is still waiting, it and the pending contact
   * are dropped: the contact belongs on the plan onboarding asked for.
   * Does nothing once the answer has been used or dropped, so a contact
   * still on its way to the onboarding plan is left alone.
   */
  dropUnusedPlanAnswers: () => void;

  // "What brought you here?" and "About them" state
  planningFor: PlanningFor | null;
  setPlanningFor: (value: PlanningFor | null) => void;
  subjectFirstName: string;
  setSubjectFirstName: (value: string) => void;
  subjectRelationship: PlanRelationship | "";
  setSubjectRelationship: (value: PlanRelationship | "") => void;

  // A caregiver's answer to "Who takes the lead?"
  leadChoice: LeadChoice | null;
  setLeadChoice: (value: LeadChoice | null) => void;

  // Contact form state
  contactFirstName: string;
  setContactFirstName: (value: string) => void;
  contactLastName: string;
  setContactLastName: (value: string) => void;
  contactPhone: string;
  setContactPhone: (value: string) => void;
  contactRelationship: string;
  setContactRelationship: (value: string) => void;
  contactEmail: string;
  setContactEmail: (value: string) => void;
  /** Empties the contact form, for a skipped step or a change of path. */
  clearContactAnswers: () => void;

  // Account creation state
  firstName: string;
  setFirstName: (value: string) => void;
  lastName: string;
  setLastName: (value: string) => void;
  userEmail: string;
  setUserEmail: (value: string) => void;

  // OTP state
  otpCode: string;
  setOtpCode: (value: string) => void;

  // Reset onboarding state (for starting over)
  resetOnboardingState: () => void;
}

const OnboardingContext = createContext<OnboardingContextType | undefined>(
  undefined,
);

interface OnboardingProviderProps {
  children: ReactNode;
}

/**
 * Tells the provider when the signed-in user is replaced: the user id
 * changes to another id (a different account) or to none (signed out, or
 * the session ended some other way).
 *
 * Signing in (none → an id) is not reported. That is the moment sign-up
 * completes, which is when the pending answers are needed.
 *
 * This only reaches a provider that is still mounted. KeyValueProvider,
 * above it, usually unmounts the provider in the same step as the user
 * change, and then this never runs: the answers held in memory go with the
 * provider, and the answer in device storage is dropped by
 * SignedInUserCacheReset (providers/QueryProvider), which sits above both.
 *
 * Renders nothing. It is a component of its own so that Clerk's re-renders
 * (one for every token refresh) stay out of the provider and its consumers.
 */
function SignedInUserWatcher({
  onUserReplaced,
}: {
  /** Called once each time the signed-in user is replaced */
  onUserReplaced: () => void;
}) {
  const { isLoaded, userId } = useAuth();
  // The user id seen last; undefined until Clerk has loaded.
  const lastUserId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!isLoaded) return;
    const previousUserId = lastUserId.current;
    const currentUserId = userId ?? null;
    lastUserId.current = currentUserId;

    if (signedInUserChange(previousUserId, currentUserId) !== "none") {
      onUserReplaced();
    }
  }, [isLoaded, userId, onUserReplaced]);

  return null;
}

export function OnboardingProvider({ children }: OnboardingProviderProps) {
  const { userId } = useAuth();
  const heldPendingContact = useSyncExternalStore(
    subscribeToPendingContact,
    getHeldPendingContact,
  );
  const pendingContact = pendingContactFor(heldPendingContact, userId);
  const { globalStorage } = useKeyValue();
  // The stored answer and who it belongs to, read once when this mounts.
  const [storedAtMount] = useState(() => {
    try {
      return readStoredPlanIntent(
        globalStorage.getString(PENDING_PLAN_INTENT_KEY),
        Date.now(),
      );
    } catch (error) {
      logger.error("Couldn't read the stored onboarding answer", error);
      return null;
    }
  });
  const [pendingPlanIntent, setPendingPlanIntentState] =
    useState<PlanIntent | null>(storedAtMount?.intent ?? null);
  const [pendingPlanIntentUserId, setPendingPlanIntentUserIdState] = useState<
    string | null
  >(storedAtMount?.userId ?? null);

  // The answer and its user as they stand right now, for code that runs
  // outside a render.
  const pendingPlanIntentRef = useRef(pendingPlanIntent);
  const pendingPlanIntentUserIdRef = useRef(pendingPlanIntentUserId);
  // See setAsidePlanAnswers.
  const setAsideIntentRef = useRef<PlanIntent | null>(null);

  /** Record who the answer in memory belongs to; null for nobody yet. */
  const setPendingPlanIntentUserId = useCallback((userId: string | null) => {
    pendingPlanIntentUserIdRef.current = userId;
    setPendingPlanIntentUserIdState(userId);
  }, []);

  // Keeps device storage in step with the answer held in memory. An answer
  // set here is new, so nobody has claimed it.
  const setPendingPlanIntent = useCallback(
    (intent: PlanIntent | null) => {
      setAsideIntentRef.current = null;
      pendingPlanIntentRef.current = intent;
      setPendingPlanIntentState(intent);
      setPendingPlanIntentUserId(null);
      try {
        if (intent) {
          globalStorage.set(
            PENDING_PLAN_INTENT_KEY,
            serializePlanIntent(intent, Date.now()),
          );
        } else {
          globalStorage.remove(PENDING_PLAN_INTENT_KEY);
        }
      } catch (error) {
        // The answer still works for this run of the app.
        logger.error("Couldn't store the onboarding answer", error);
      }
    },
    [globalStorage, setPendingPlanIntentUserId],
  );

  const claimPendingPlanIntent = useCallback(
    (userId: string) => {
      if (!pendingPlanIntentRef.current) return;
      const claimedBy = pendingPlanIntentUserIdRef.current;
      if (claimedBy === userId) return;

      // Step 1: tie the stored answer to this user. Skipped when the answer
      // in memory is already known to be someone else's.
      let isAnotherUsers = claimedBy !== null;
      if (!isAnotherUsers) {
        try {
          const outcome = claimStoredPlanIntent(
            globalStorage,
            userId,
            Date.now(),
          );
          isAnotherUsers = outcome === "removed";
        } catch (error) {
          // The claim still holds for this run of the app.
          logger.error("Couldn't store whose onboarding answer this is", error);
        }
      }

      // Step 2a: another user's answer. It, and the contact typed with it,
      // are not for this account.
      if (isAnotherUsers) {
        logger.info("Onboarding answers were another user's: dropping them");
        setPendingPlanIntent(null);
        clearPendingContact();
        return;
      }
      // Step 2b: this user's from now on.
      setPendingPlanIntentUserId(userId);
    },
    [globalStorage, setPendingPlanIntent, setPendingPlanIntentUserId],
  );

  // Read from globalStorage — this is a device-level flag, not per-user.
  // Using user-scoped storage breaks because the flag is set before
  // signIn.finalize() (when userId is still null), then userId changes
  // after auth completes, pointing to a different storage instance.
  const hasCompletedInitialOnboarding = useGlobalStorageValue({
    key: ONBOARDING_COMPLETE_KEY,
    get: (s) =>
      s.getBoolean(ONBOARDING_COMPLETE_KEY) ||
      s.getString(ONBOARDING_COMPLETE_KEY) === "true",
  });

  const setHasCompletedInitialOnboarding = (value: boolean) => {
    try {
      globalStorage.set(ONBOARDING_COMPLETE_KEY, value);
    } catch (error) {
      logger.error("Failed to save onboarding state", error);
    }
  };

  // "What brought you here?" and "About them" state
  const [planningFor, setPlanningFor] = useState<PlanningFor | null>(null);
  const [subjectFirstName, setSubjectFirstName] = useState("");
  const [subjectRelationship, setSubjectRelationship] = useState<
    PlanRelationship | ""
  >("");
  const [leadChoice, setLeadChoice] = useState<LeadChoice | null>(null);

  // Contact form state
  const [contactFirstName, setContactFirstName] = useState("");
  const [contactLastName, setContactLastName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactRelationship, setContactRelationship] = useState("");
  const [contactEmail, setContactEmail] = useState("");

  // Account creation state
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [userEmail, setUserEmail] = useState("");

  // OTP state
  const [otpCode, setOtpCode] = useState("");

  const clearPendingPlanIntent = useCallback(() => {
    setPendingPlanIntent(null);
  }, [setPendingPlanIntent]);

  const setAsidePlanAnswers = () => {
    setPendingPlanIntent(null);
    clearPendingContact();
    setAsideIntentRef.current = buildPlanIntent({
      planningFor,
      subjectFirstName,
      subjectRelationship,
    });
  };

  const dropUnusedPlanAnswers = useCallback(() => {
    if (!pendingPlanIntentRef.current) return;
    logger.info("Plan created another way: dropping the onboarding answers");
    setPendingPlanIntent(null);
    clearPendingContact();
  }, [setPendingPlanIntent]);

  // The pending answers belong to whoever was about to sign up. They are
  // dropped when the signed-in user is replaced, so one account's answers
  // can't become another account's plan or contact.
  // - This clears the copies held in memory, when this provider is still
  //   mounted after the change (see SignedInUserWatcher).
  // - The stored answer is dropped above this provider, for every way a
  //   session ends (SignedInUserCacheReset).
  const dropPendingAnswers = useCallback(() => {
    logger.info("Signed-in user replaced: dropping pending onboarding answers");
    setPendingPlanIntent(null);
    clearPendingContact();
  }, [setPendingPlanIntent]);

  const clearContactAnswers = useCallback(() => {
    setContactFirstName("");
    setContactLastName("");
    setContactPhone("");
    setContactRelationship("");
    setContactEmail("");
  }, []);

  const handOverContact = (userId: string) => {
    const pending = pendingPlanIntentRef.current;
    const intent = planIntentAtSignUp(pending, setAsideIntentRef.current);
    if (intent !== pending) setPendingPlanIntent(intent);
    if (!takesContactAlong(intent)) return;
    const contact = buildPendingContact({
      planningFor,
      leadChoice,
      contactFirstName,
      contactLastName,
      contactRelationship,
      contactPhone,
      contactEmail,
    });
    if (contact) holdPendingContact(contact, userId);
  };

  // Clears what the screens hold. The pending contact and pending plan intent
  // are left alone: they are read after authentication.
  const resetOnboardingState = () => {
    setPlanningFor(null);
    setSubjectFirstName("");
    setSubjectRelationship("");
    setLeadChoice(null);
    clearContactAnswers();
    setFirstName("");
    setLastName("");
    setUserEmail("");
    setOtpCode("");
  };

  return (
    <OnboardingContext.Provider
      value={{
        hasCompletedInitialOnboarding,
        setHasCompletedInitialOnboarding,
        isOnboardingStateLoaded: true,
        pendingContact,
        clearPendingContact,
        handOverContact,
        pendingPlanIntent,
        setPendingPlanIntent,
        clearPendingPlanIntent,
        setAsidePlanAnswers,
        pendingPlanIntentUserId,
        claimPendingPlanIntent,
        dropUnusedPlanAnswers,
        planningFor,
        setPlanningFor,
        subjectFirstName,
        setSubjectFirstName,
        subjectRelationship,
        setSubjectRelationship,
        leadChoice,
        setLeadChoice,
        contactFirstName,
        setContactFirstName,
        contactLastName,
        setContactLastName,
        contactPhone,
        setContactPhone,
        contactRelationship,
        setContactRelationship,
        contactEmail,
        setContactEmail,
        clearContactAnswers,
        firstName,
        setFirstName,
        lastName,
        setLastName,
        userEmail,
        setUserEmail,
        otpCode,
        setOtpCode,
        resetOnboardingState,
      }}
    >
      <SignedInUserWatcher onUserReplaced={dropPendingAnswers} />
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboardingContext() {
  const context = useContext(OnboardingContext);
  if (context === undefined) {
    throw new Error(
      "useOnboardingContext must be used within an OnboardingProvider",
    );
  }
  return context;
}
