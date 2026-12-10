/**
 * PlanLocaleProvider - wording that follows the open plan
 *
 * - A plan shared with the user: family wording ("they/their")
 * - A plan the user manages for someone else: caregiver wording, naming
 *   that person the way the user calls them
 * - The user's own plan (or no plan yet): owner wording ("you/your")
 */

import React from "react";

import { usePlan } from "@/data/PlanProvider";
import { getStewardSubjectName } from "@/lib/planDisplay";

import { PerspectiveProvider } from "./LocaleContext";

export function PlanLocaleProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isViewingSharedPlan, isSteward, activeOwnedPlan } = usePlan();

  if (isViewingSharedPlan) {
    return (
      <PerspectiveProvider perspective="family" subjectName={null}>
        {children}
      </PerspectiveProvider>
    );
  }

  const subjectName =
    isSteward && activeOwnedPlan
      ? getStewardSubjectName(activeOwnedPlan)
      : null;

  return (
    <PerspectiveProvider
      perspective={isSteward ? "caregiver" : "owner"}
      subjectName={subjectName}
    >
      {children}
    </PerspectiveProvider>
  );
}
