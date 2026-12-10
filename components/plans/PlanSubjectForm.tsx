/**
 * PlanSubjectForm - The fields about the person a plan is for
 *
 * Controlled: the parent holds the values and decides what happens on
 * submit. The form only shows fields and their messages; it never navigates
 * or saves. Used by "Add a person" and plan editing, and written so
 * onboarding can reuse it.
 *
 * Validation lives in lib/planSubject (validatePlanSubject), so the parent
 * can run the same check before saving.
 */

import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { colors, spacing, typography } from "@/constants/theme";
import {
  PLAN_FIELD_MAX_LENGTHS,
  PLAN_RELATIONSHIP_OPTIONS,
  calledNamePlaceholder,
  isPlanRelationship,
  validatePlanSubject,
  type PlanSubjectField,
  type PlanSubjectValues,
} from "@/lib/planSubject";

interface PlanSubjectFormProps {
  values: PlanSubjectValues;
  onChange: (values: PlanSubjectValues) => void;
  /**
   * Show every field's message, also for fields the user hasn't visited.
   * Set it once the user has tried to save.
   */
  showAllErrors?: boolean;
  /** Make every field read-only, e.g. while saving */
  disabled?: boolean;
  /**
   * The signed-in user's email. "Their email" can't be the same address;
   * the field says so when it is.
   */
  ownEmail?: string | null;
}

/** Relationship choices in the shape Select takes. */
const RELATIONSHIP_SELECT_OPTIONS = PLAN_RELATIONSHIP_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));

/** How long the email note takes to fade in, in milliseconds. */
const NOTE_FADE_MS = 200;

export function PlanSubjectForm({
  values,
  onChange,
  showAllErrors = false,
  disabled = false,
  ownEmail,
}: PlanSubjectFormProps) {
  // Fields the user has left, so a message doesn't appear while they type.
  const [visitedFields, setVisitedFields] = useState<
    Partial<Record<PlanSubjectField, boolean>>
  >({});
  const [isEmailNoteOpen, setIsEmailNoteOpen] = useState(false);

  const errors = validatePlanSubject(values, ownEmail);

  const errorFor = (field: PlanSubjectField): string | undefined =>
    showAllErrors || visitedFields[field] ? errors[field] : undefined;

  const markVisited = (field: PlanSubjectField) =>
    setVisitedFields((visited) => ({ ...visited, [field]: true }));

  const setText = (field: PlanSubjectField) => (text: string) =>
    onChange({ ...values, [field]: text });

  return (
    <View>
      <View style={styles.nameRow}>
        <Input
          label="First name"
          value={values.firstName}
          onChangeText={setText("firstName")}
          onBlur={() => markVisited("firstName")}
          errorMessage={errorFor("firstName")}
          maxLength={PLAN_FIELD_MAX_LENGTHS.firstName}
          autoCapitalize="words"
          autoComplete="off"
          autoCorrect={false}
          textContentType="none"
          disabled={disabled}
          containerStyle={styles.nameField}
        />
        <Input
          label="Last name"
          value={values.lastName}
          onChangeText={setText("lastName")}
          onBlur={() => markVisited("lastName")}
          errorMessage={errorFor("lastName")}
          placeholder="Optional"
          maxLength={PLAN_FIELD_MAX_LENGTHS.lastName}
          autoCapitalize="words"
          autoComplete="off"
          autoCorrect={false}
          textContentType="none"
          disabled={disabled}
          containerStyle={styles.nameField}
        />
      </View>

      <Input
        label="What do you call them? (optional)"
        value={values.calledName}
        onChangeText={setText("calledName")}
        onBlur={() => markVisited("calledName")}
        errorMessage={errorFor("calledName")}
        placeholder={calledNamePlaceholder(values.relationship)}
        maxLength={PLAN_FIELD_MAX_LENGTHS.calledName}
        autoCapitalize="words"
        autoComplete="off"
        autoCorrect={false}
        textContentType="none"
        disabled={disabled}
      />

      <Select
        label="Relationship (optional)"
        value={values.relationship}
        onValueChange={(selected) =>
          onChange({
            ...values,
            relationship: isPlanRelationship(selected) ? selected : "",
          })
        }
        options={RELATIONSHIP_SELECT_OPTIONS}
        placeholder="Who they are to you"
        clearable
        disabled={disabled}
      />

      <Input
        label="Their email (optional)"
        value={values.email}
        onChangeText={setText("email")}
        onBlur={() => markVisited("email")}
        errorMessage={errorFor("email")}
        placeholder="name@example.com"
        maxLength={PLAN_FIELD_MAX_LENGTHS.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        textContentType="none"
        disabled={disabled}
        containerStyle={styles.emailField}
      />

      {/* Expandable note: what the email is (and isn't) used for */}
      <Pressable
        onPress={() => setIsEmailNoteOpen((isOpen) => !isOpen)}
        style={styles.noteToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: isEmailNoteOpen }}
        accessibilityLabel="What happens with their email?"
      >
        <Text style={styles.noteToggleText}>
          What happens with their email?
        </Text>
        <Ionicons
          name={isEmailNoteOpen ? "chevron-up" : "chevron-down"}
          size={16}
          color={colors.primaryStrong}
        />
      </Pressable>
      {isEmailNoteOpen && (
        <Animated.View entering={FadeIn.duration(NOTE_FADE_MS)}>
          <Text style={styles.noteText}>
            For now, it’s only kept with the plan. Legacy Made doesn’t email
            them or share anything with them unless you send an invitation
            yourself.
          </Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  nameRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  nameField: {
    flex: 1,
  },
  emailField: {
    marginBottom: 0,
  },
  noteToggle: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.xs,
    minHeight: 44,
  },
  noteToggleText: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.bodySmall,
    color: colors.primaryStrong,
  },
  noteText: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textSecondary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.relaxed,
    marginBottom: spacing.sm,
  },
});
