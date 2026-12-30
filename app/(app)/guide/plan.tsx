/**
 * "See the whole plan": every part of the plan on screen, on one page.
 *
 * It only shows and opens. Each row leads to that section's normal screen.
 */

import {
  Redirect,
  Stack,
  type Href,
  useNavigationContainerRef,
  useRouter,
} from "expo-router";
import React, { useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PlanOverview } from "@/components/guidance/PlanOverview";
import { colors, spacing } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useGuidePlan } from "@/hooks/guidance/useGuidePlan";
import { useRefreshOnReturn } from "@/hooks/guidance/useRefreshOnReturn";
import { isCaring } from "@/lib/guidance/engine";
import { GUIDED_PLANNING } from "@/lib/guidance/flag";
import { sharingTab } from "@/lib/guidance/routes";
import { planOverview, type OverviewRow } from "@/lib/guidance/overview";

const HOME: Href = "/(app)/(tabs)/home";

export default function PlanRoute() {
  const { isReadOnly, planId } = usePlan();
  if (!GUIDED_PLANNING || isReadOnly) return <Redirect href={HOME} />;
  return <PlanScreen key={planId} />;
}

function PlanScreen() {
  const router = useRouter();
  const navigation = useNavigationContainerRef();
  const insets = useSafeAreaInsets();
  const { status, snapshot, refreshItems } = useGuidePlan();
  useRefreshOnReturn(refreshItems);

  const overview = useMemo(
    () => (status === "ready" ? planOverview(snapshot) : null),
    [snapshot, status],
  );

  const lastOpened = useRef(0);
  const open = (row: OverviewRow) => {
    // A double tap would open the section twice
    const now = Date.now();
    if (now - lastOpened.current < 600) return;
    lastOpened.current = now;
    // Sharing is a tab, already under this page. The rest open on top of it.
    const tab =
      row.key === "family.access"
        ? sharingTab(navigation.getRootState())
        : null;
    if (tab) router.dismissTo(tab as Href);
    else router.push(row.route as Href);
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(HOME);
  };

  // Couldn't load must never look like nothing saved
  if (status === "error") return <Redirect href={HOME} />;

  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <PlanOverview
        name={isCaring(snapshot) ? snapshot.name : undefined}
        overview={overview}
        onOpen={open}
        onWords={(row) => router.push(`/guide?go=words&key=${row.key}` as Href)}
        onBack={goBack}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: spacing.sm,
  },
});
