/**
 * PlanSwitcher - The header's quick way to move between plans
 *
 * Shows the open plan's chip and name in the header. Tapping it opens a
 * sheet listing every plan the account can open (own, managed, shared);
 * tapping a plan there opens it right away. A link at the bottom goes to
 * the Plans tab for everything else.
 *
 * The header only renders this when there is more than one plan to choose
 * from.
 *
 * The sheet's content is drawn outside the app's providers (it is portaled
 * to the root), so everything it shows is worked out here and passed down
 * to plain components.
 */

import { Ionicons } from "@expo/vector-icons";
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import React, { useCallback, useRef } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";

import { borderRadius, colors, spacing, typography } from "@/constants/theme";
import { usePlanList, type PlanListItem } from "@/hooks/usePlanList";
import { usePlanSwitching, useShowTab } from "@/hooks/usePlanSwitching";

import { PlanAvatar } from "./PlanAvatar";

/** Largest share of the screen's height the sheet may take before scrolling. */
const MAX_SHEET_HEIGHT_RATIO = 0.7;

/** Chip size in the header; matches the header's other avatars. */
const HEADER_AVATAR_SIZE = 28;

/** Extra touch area above and below the header row, to reach 44pt. */
const TRIGGER_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

interface PlanSwitcherProps {
  /** True on the tinted bar shown while a shared plan is open */
  onSharedBar?: boolean;
}

export function PlanSwitcher({ onSharedBar = false }: PlanSwitcherProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const sheetRef = useRef<BottomSheetModal>(null);
  const { ownPlan, managedPlans, sharedPlans, openPlan } = usePlanList();
  const { switchToOwnedPlan, switchToSharedPlan } = usePlanSwitching();
  const showTab = useShowTab();

  const handleSelect = (item: PlanListItem) => {
    sheetRef.current?.dismiss();
    if (item.isOpen) return;
    if (item.kind === "shared") {
      switchToSharedPlan(item.sharedPlan);
    } else {
      switchToOwnedPlan(item.plan);
    }
  };

  const handleSeeAllPlans = () => {
    sheetRef.current?.dismiss();
    showTab("/(app)/(tabs)/plans");
  };

  const renderBackdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.4}
      />
    ),
    [],
  );

  const containerComponent = useCallback(
    ({ children }: { children?: React.ReactNode }) =>
      Platform.OS === "ios" ? (
        <FullWindowOverlay>{children}</FullWindowOverlay>
      ) : (
        <>{children}</>
      ),
    [],
  );

  if (!openPlan) return <View style={styles.triggerPlaceholder} />;

  return (
    <>
      <Pressable
        onPress={() => sheetRef.current?.present()}
        style={({ pressed }) => [
          styles.trigger,
          pressed && styles.triggerPressed,
        ]}
        hitSlop={TRIGGER_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel={`${openPlan.name}, open now`}
        accessibilityHint="Shows your plans so you can open another one"
      >
        <PlanAvatar
          initial={openPlan.initial}
          accent={openPlan.accent}
          size={HEADER_AVATAR_SIZE}
        />
        <Text
          style={[styles.triggerText, onSharedBar && styles.triggerTextShared]}
          numberOfLines={1}
        >
          {openPlan.name}
        </Text>
        <Ionicons
          name="chevron-down"
          size={16}
          color={onSharedBar ? colors.featureFamilyDark : colors.textSecondary}
        />
      </Pressable>

      <BottomSheetModal
        ref={sheetRef}
        enableDynamicSizing
        maxDynamicContentSize={windowHeight * MAX_SHEET_HEIGHT_RATIO}
        backdropComponent={renderBackdrop}
        containerComponent={containerComponent}
        enablePanDownToClose
        handleIndicatorStyle={styles.handleIndicator}
        backgroundStyle={styles.sheetBackground}
      >
        <BottomSheetScrollView
          contentContainerStyle={[
            styles.sheetContent,
            { paddingBottom: insets.bottom + spacing.md },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.sheetTitle} accessibilityRole="header">
            Your plans
          </Text>

          {ownPlan && <SwitcherRow item={ownPlan} onSelect={handleSelect} />}

          <SwitcherGroup
            label="Plans I manage"
            items={managedPlans}
            onSelect={handleSelect}
          />
          <SwitcherGroup
            label="Shared with me"
            items={sharedPlans}
            onSelect={handleSelect}
          />

          <Pressable
            onPress={handleSeeAllPlans}
            style={({ pressed }) => [
              styles.allPlansLink,
              pressed && styles.allPlansLinkPressed,
            ]}
            accessibilityRole="button"
          >
            <Text style={styles.allPlansText}>See all plans</Text>
            <Ionicons
              name="chevron-forward"
              size={16}
              color={colors.primaryStrong}
            />
          </Pressable>
        </BottomSheetScrollView>
      </BottomSheetModal>
    </>
  );
}

interface SwitcherGroupProps {
  label: string;
  items: PlanListItem[];
  onSelect: (item: PlanListItem) => void;
}

/** A labeled group of plans; renders nothing when the group is empty. */
function SwitcherGroup({ label, items, onSelect }: SwitcherGroupProps) {
  if (items.length === 0) return null;

  return (
    <View>
      <Text style={styles.groupLabel}>{label}</Text>
      {items.map((item) => (
        <SwitcherRow key={item.id} item={item} onSelect={onSelect} />
      ))}
    </View>
  );
}

interface SwitcherRowProps {
  item: PlanListItem;
  onSelect: (item: PlanListItem) => void;
}

/** One plan in the sheet: chip, name, a short second line, and the open mark. */
function SwitcherRow({ item, onSelect }: SwitcherRowProps) {
  const spokenParts = [item.name, item.detail, item.isOpen ? "Open now" : null];

  return (
    <Pressable
      onPress={() => onSelect(item)}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      accessibilityRole="button"
      accessibilityLabel={spokenParts.filter(Boolean).join(", ")}
      accessibilityHint={item.isOpen ? undefined : "Opens this plan"}
      accessibilityState={{ selected: item.isOpen }}
    >
      <PlanAvatar initial={item.initial} accent={item.accent} size={36} />
      <View style={styles.rowInfo}>
        <Text style={styles.rowName} numberOfLines={1}>
          {item.name}
        </Text>
        {item.detail && (
          <Text style={styles.rowDetail} numberOfLines={1}>
            {item.detail}
          </Text>
        )}
      </View>
      {item.isOpen && (
        <View style={styles.openMark}>
          <Ionicons name="checkmark" size={16} color={colors.primaryStrong} />
          <Text style={styles.openMarkText}>Open now</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Header trigger
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: spacing.sm,
    borderRadius: borderRadius.sm,
  },
  triggerPressed: {
    opacity: 0.6,
  },
  triggerPlaceholder: {
    height: HEADER_AVATAR_SIZE,
  },
  triggerText: {
    flexShrink: 1,
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.textPrimary,
  },
  triggerTextShared: {
    color: colors.featureFamilyDark,
  },
  // Sheet
  handleIndicator: {
    backgroundColor: colors.border,
    width: 36,
  },
  sheetBackground: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: borderRadius.lg,
    borderTopRightRadius: borderRadius.lg,
  },
  sheetContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  sheetTitle: {
    fontFamily: typography.fontFamily.serif,
    fontSize: typography.sizes.titleLarge,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  groupLabel: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.label,
    color: colors.textTertiary,
    letterSpacing: 1,
    textTransform: "uppercase",
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    marginHorizontal: -spacing.sm,
    borderRadius: borderRadius.md,
    gap: spacing.md,
  },
  rowPressed: {
    backgroundColor: colors.surfaceSecondary,
  },
  rowInfo: {
    flex: 1,
    gap: 2,
  },
  rowName: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: colors.textPrimary,
  },
  rowDetail: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.caption,
    color: colors.textSecondary,
  },
  openMark: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  openMarkText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.primaryStrong,
  },
  allPlansLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    minHeight: 48,
    marginTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  allPlansLinkPressed: {
    opacity: 0.6,
  },
  allPlansText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.body,
    color: colors.primaryStrong,
  },
});
