/**
 * Offline Recovery — Recovery Document Generation
 *
 * Generates a 12-word BIP-39 mnemonic, derives a wrapping key from the entropy,
 * encrypts each owned plan's DEK, stores the encrypted blobs on the server, and
 * generates a branded PDF recovery document with QR code and word grid.
 *
 * One document opens every plan it was made for:
 * - A plan added later isn't covered (the words aren't kept), so the screen
 *   says which plans the current document doesn't open. A new document
 *   covers everything and replaces the old one.
 * - A plan this device can't unlock is left out of a document made here.
 *
 * Per docs/e2ee-recovery-document-plan.md:
 * - 12 words (not 24) — simpler, sufficient security
 * - No PIN — Clerk auth is the gate
 * - PDF generated entirely client-side via expo-print
 * - QR code encodes the mnemonic string
 *
 * Uses PUT /encryption/recovery-document for atomic create/replace
 * to ensure old recovery documents are properly invalidated.
 */

import { keyBackupStyles as shared } from "@/components/settings/keyBackupStyles";
import { colors, spacing, typography } from "@/constants/theme";
import type { Plan } from "@/api/types";
import { usePlan } from "@/data/PlanProvider";
import {
  useConfirmRecoveryDocument,
  useDisableRecoveryDocumentMutation,
  useGenerateRecoveryDocumentMutation,
  type BackupCoverage,
} from "@/hooks/queries/useKeyBackupMutations";
import { useCrypto } from "@/lib/crypto/CryptoProvider";
import { logger } from "@/lib/logger";
import {
  formatNameList,
  getOwnedPlanName,
  getOwnedPlanNames,
} from "@/lib/planDisplay";
import {
  deleteRecoveryDocument,
  nameRecoveryDocument,
} from "@/lib/recoveryDocumentFile";
import { useAuth } from "@clerk/expo";
import { Ionicons } from "@expo/vector-icons";
import * as Print from "expo-print";
import { Stack } from "expo-router";
import * as Sharing from "expo-sharing";
import QRCode from "qrcode";
import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Escape text (plan names are typed by the user) for use in the PDF's HTML. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * What to say when a new document couldn't be applied to some of the plans
 * waiting in "Recently deleted". Until it is, the previous document's copy
 * of such a plan would come back with a restore.
 *
 * @param count deleted plans whose recovery copy couldn't be changed
 * @returns null when every deleted plan was updated
 */
function describeDeletedPlansNotUpdated(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? "One of your recently deleted plans couldn\u2019t be updated for this document. If you restore it, make a new recovery document afterward."
    : `${count} of your recently deleted plans couldn\u2019t be updated for this document. If you restore one of them, make a new recovery document afterward.`;
}

/**
 * Explain why the current document doesn't open some plans, and what to do.
 *
 * @param uncoveredPlans owned plans the document doesn't open
 * @param documentCreatedAt ISO time the document was made; null when unknown
 * @param madeOnThisDevice true when the document was just made here, so the
 *   plans were left out because this device can't unlock them
 * @returns null when the document opens every plan
 */
function describeCoverageGap(
  uncoveredPlans: Plan[],
  documentCreatedAt: string | null,
  madeOnThisDevice: boolean,
): string | null {
  if (uncoveredPlans.length === 0) return null;

  const names = formatNameList(uncoveredPlans.map(getOwnedPlanName));
  const several = uncoveredPlans.length > 1;

  // Made here just now: the plans aren't unlocked on this device.
  if (madeOnThisDevice) {
    return several
      ? `This document doesn\u2019t open ${names}, because those plans aren\u2019t available on this device yet. Once they are, making a new document covers everything and replaces this one.`
      : `This document doesn\u2019t open ${names}, because that plan isn\u2019t available on this device yet. Once it is, making a new document covers everything and replaces this one.`;
  }

  // Every uncovered plan is newer than the document.
  const documentTime = documentCreatedAt
    ? new Date(documentCreatedAt).getTime()
    : null;
  const allAddedLater =
    documentTime !== null &&
    uncoveredPlans.every(
      (plan) => new Date(plan.createdAt).getTime() > documentTime,
    );
  if (allAddedLater) {
    return several
      ? `This document was made before ${names} were added, so it doesn\u2019t open them. Making a new document covers everything and replaces this one.`
      : `This document was made before ${names} was added, so it doesn\u2019t open that plan. Making a new document covers everything and replaces this one.`;
  }

  // Otherwise the plans weren't unlocked on the device that made it.
  return several
    ? `This document doesn\u2019t open ${names}. Making a new document on a device where they\u2019re available covers everything and replaces this one.`
    : `This document doesn\u2019t open ${names}. Making a new document on a device where it\u2019s available covers everything and replaces this one.`;
}

/**
 * Generate the HTML template for the recovery document PDF.
 *
 * @param date when the document was made, already formatted for display
 * @param coveredPlanNames names of the plans the document opens, printed
 *   under the date; null to leave the line out (an account with one plan)
 */
function generatePDFHtml(
  words: string[],
  qrSvg: string,
  date: string,
  coveredPlanNames: string[] | null,
): string {
  const wordRows = [];
  for (let i = 0; i < 6; i++) {
    wordRows.push(`
      <tr>
        <td class="word-num">${i + 1}.</td>
        <td class="word">${words[i]}</td>
        <td class="word-num">${i + 7}.</td>
        <td class="word">${words[i + 6]}</td>
      </tr>
    `);
  }

  const coversLine =
    coveredPlanNames && coveredPlanNames.length > 0
      ? `<div class="covers">Plans this document opens: ${escapeHtml(
          formatNameList(coveredPlanNames),
        )}</div>`
      : "";

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        @page { margin: 40px 50px; }
        body {
          font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif;
          color: #1A1A1A;
          line-height: 1.5;
        }
        .header {
          text-align: center;
          margin-bottom: 32px;
          padding-bottom: 16px;
          border-bottom: 1px solid #E8E6E3;
        }
        .logo-text {
          font-size: 24px;
          font-weight: 600;
          color: #8a9785;
          letter-spacing: 1px;
        }
        .title {
          font-size: 28px;
          font-weight: 600;
          margin: 24px 0 8px;
          color: #1A1A1A;
        }
        .date {
          font-size: 13px;
          color: #9B9B9B;
        }
        .covers {
          font-size: 13px;
          color: #6B6B6B;
          margin-top: 4px;
        }
        .content {
          display: flex;
          flex-direction: row;
          gap: 32px;
          margin: 32px 0;
          align-items: flex-start;
        }
        .qr-container {
          flex-shrink: 0;
          padding: 12px;
          border: 1px solid #E8E6E3;
          border-radius: 12px;
          background: #fff;
        }
        .qr-container svg {
          display: block;
        }
        .words-table {
          flex: 1;
          border-collapse: collapse;
        }
        .words-table td {
          padding: 8px 12px;
          font-size: 16px;
        }
        .word-num {
          color: #9B9B9B;
          font-size: 13px;
          text-align: right;
          width: 30px;
          padding-right: 4px;
        }
        .word {
          font-weight: 600;
          font-size: 17px;
          letter-spacing: 0.5px;
        }
        .instructions {
          margin-top: 40px;
          padding: 20px;
          background: #F5F4F2;
          border-radius: 12px;
          font-size: 14px;
          color: #6B6B6B;
          line-height: 1.7;
        }
        .instructions strong {
          color: #1A1A1A;
          display: block;
          margin-bottom: 8px;
          font-size: 15px;
        }
        .footer {
          margin-top: 40px;
          padding-top: 16px;
          border-top: 1px solid #E8E6E3;
          font-size: 12px;
          color: #9B9B9B;
          text-align: center;
        }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="logo-text">Legacy Made</div>
      </div>

      <div class="title">Recovery Document</div>
      <div class="date">Generated: ${date}</div>
      ${coversLine}

      <div class="content">
        <div class="qr-container">
          ${qrSvg}
        </div>
        <table class="words-table">
          ${wordRows.join("")}
        </table>
      </div>

      <div class="instructions">
        <strong>To recover your plan:</strong>
        Open the Legacy Made app on a new device, sign in to your account, and
        choose "Recovery Document" from the recovery options. Scan the QR code above
        or enter your 12 words manually.
        <br><br>
        You will also need access to your Legacy Made account (email sign-in).
        <br><br>
        Store this document somewhere safe — with your important papers, in a safe,
        or with a trusted person.
      </div>

      <div class="footer">
        This document was generated on your device. Legacy Made does not have a copy.
      </div>
    </body>
    </html>
  `;
}

export default function KeyBackupPhraseScreen() {
  const insets = useSafeAreaInsets();
  const { ownedPlans, oldestOwnedPlanId } = usePlan();
  const { userId } = useAuth();
  const { backupStatus } = useCrypto();

  const ownedPlanIds = useMemo(
    () => ownedPlans.map((plan) => plan.id),
    [ownedPlans],
  );

  // Only the stable parts of each mutation are used in callbacks.
  const {
    mutateAsync: generateDocument,
    reset: resetGenerate,
    isPending: isGeneratePending,
    error: generateMutationError,
  } = useGenerateRecoveryDocumentMutation();
  const {
    mutateAsync: disableDocument,
    reset: resetDisable,
    isPending: isDisablePending,
    error: disableMutationError,
  } = useDisableRecoveryDocumentMutation();
  const confirmDocument = useConfirmRecoveryDocument();

  const isAlreadyConfigured = backupStatus.recoveryPhrase.configured;

  const [words, setWords] = useState<string[] | null>(null);
  // Which plans the document made in this visit opens (null: none made yet)
  const [madeHere, setMadeHere] = useState<BackupCoverage | null>(null);
  // Deleted plans the document made in this visit couldn't be applied to
  const [deletedPlansNotUpdated, setDeletedPlansNotUpdated] = useState(0);
  const [isSavingPDF, setIsSavingPDF] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isComplete, setIsComplete] = useState(false);
  const [isRemoved, setIsRemoved] = useState(false);
  const [step, setStep] = useState<"intro" | "words">("intro");

  const error =
    generateMutationError?.message ?? disableMutationError?.message ?? pdfError;

  // Close modal and show configured state
  const handleSaved = useCallback(() => {
    confirmDocument(ownedPlanIds);
    // Android hands the receiving app a link to this file, and it may still
    // be reading it. There the copy goes when the app next opens.
    if (Platform.OS !== "android") {
      try {
        deleteRecoveryDocument();
      } catch (err) {
        logger.error("E2EE: Failed to delete the temporary recovery PDF", err);
      }
    }
    setStep("intro");
    setWords(null);
    setPdfError(null);
    setIsComplete(true);
  }, [ownedPlanIds, confirmDocument]);

  // The server already has the new document by now, so without this the app
  // would call it set up although nobody has the words.
  const handleLeaveUnsaved = useCallback(async () => {
    setStep("intro");
    setWords(null);
    setPdfError(null);
    setIsComplete(false);
    setMadeHere(null);
    setDeletedPlansNotUpdated(0);
    if (ownedPlanIds.length === 0) return;

    resetDisable();
    try {
      await disableDocument({ planIds: ownedPlanIds });
    } catch {
      // Error is captured by the mutation's onError + derived `error` state
    }
  }, [ownedPlanIds, disableDocument, resetDisable]);

  const handleDismissModal = useCallback(() => {
    if (isSavingPDF) return;

    Alert.alert(
      "Leave without saving?",
      "You haven\u2019t saved your recovery document yet. If you leave now, these words won\u2019t work, and you\u2019ll need to create a new document.",
      [
        { text: "Stay", style: "cancel" },
        { text: "I wrote down the words", onPress: handleSaved },
        {
          text: "Leave",
          style: "destructive",
          onPress: handleLeaveUnsaved,
        },
      ],
    );
  }, [isSavingPDF, handleSaved, handleLeaveUnsaved]);

  const handleGenerate = useCallback(async () => {
    if (ownedPlanIds.length === 0 || !userId) return;

    resetGenerate();
    try {
      const result = await generateDocument({
        planIds: ownedPlanIds,
        oldestPlanId: oldestOwnedPlanId,
        userId,
      });
      setWords(result.words);
      setMadeHere({
        coveredPlanIds: result.coveredPlanIds,
        uncoveredPlanIds: result.uncoveredPlanIds,
        failedPlanIds: result.failedPlanIds,
      });
      setDeletedPlansNotUpdated(result.deletedPlansNotUpdated);
      setStep("words");
    } catch {
      // Error is captured by the mutation's onError + derived `error` state
    }
  }, [
    ownedPlanIds,
    oldestOwnedPlanId,
    userId,
    generateDocument,
    resetGenerate,
  ]);

  const handleGenerateWithConfirmation = useCallback(() => {
    if (isAlreadyConfigured) {
      Alert.alert(
        "Replace your recovery document?",
        "Your current document will no longer work to recover your data. You\u2019ll create a new one to take its place.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Replace",
            style: "destructive",
            onPress: handleGenerate,
          },
        ],
      );
    } else {
      handleGenerate();
    }
  }, [isAlreadyConfigured, handleGenerate]);

  const handleRemove = useCallback(() => {
    Alert.alert(
      "Permanently disable your recovery document?",
      "Your current document will permanently stop working and can never be used to recover your account. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Disable Permanently",
          style: "destructive",
          onPress: async () => {
            if (ownedPlanIds.length === 0) return;

            resetDisable();
            try {
              await disableDocument({ planIds: ownedPlanIds });
              setIsComplete(false);
              setMadeHere(null);
              setDeletedPlansNotUpdated(0);
              setIsRemoved(true);
            } catch {
              // Error is captured by the mutation's onError + derived `error` state
            }
          },
        },
      ],
    );
  }, [ownedPlanIds, disableDocument, resetDisable]);

  const handleGeneratePDF = useCallback(async () => {
    if (!words) return;

    setIsSavingPDF(true);
    setPdfError(null);

    try {
      // Generate QR code SVG
      const mnemonicString = words.join(" ");
      const qrSvg = await new Promise<string>((resolve, reject) => {
        QRCode.toString(
          mnemonicString,
          { type: "svg", width: 160, errorCorrectionLevel: "H" },
          (err: Error | null | undefined, svg: string) => {
            if (err) reject(err);
            else resolve(svg);
          },
        );
      });

      // Generate PDF
      const date = new Date().toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      // With several plans, the document says which ones it opens.
      const coveredPlanNames =
        ownedPlans.length > 1 && madeHere
          ? getOwnedPlanNames(ownedPlans, madeHere.coveredPlanIds)
          : null;
      const html = generatePDFHtml(words, qrSvg, date, coveredPlanNames);

      const { uri } = await Print.printToFileAsync({ html });

      // Share the PDF
      await Sharing.shareAsync(nameRecoveryDocument(uri), {
        mimeType: "application/pdf",
        dialogTitle: "Save your Recovery Document",
      });

      // The share sheet closes the same way whether or not anything was
      // saved, and the words can't be shown again after this.
      Alert.alert(
        "Did you save it?",
        "If you lose your phone, you\u2019ll need this document or these 12 words to get back in. They won\u2019t be shown again.",
        [
          { text: "Not yet", style: "cancel" },
          { text: "Yes, it\u2019s saved", onPress: handleSaved },
        ],
      );
    } catch (err) {
      logger.error("E2EE: Failed to generate recovery PDF", err);
      setPdfError(
        err instanceof Error ? err.message : "Failed to generate PDF",
      );
    } finally {
      setIsSavingPDF(false);
    }
  }, [words, ownedPlans, madeHere, handleSaved]);

  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  const isOn = isAlreadyConfigured || isComplete;

  const bannerIcon = isOn
    ? ("checkmark-circle" as const)
    : ("close-circle" as const);
  const bannerIconColor = isOn ? colors.success : colors.textTertiary;
  const bannerTitle = isOn
    ? "Recovery document is set up"
    : isRemoved
      ? "Recovery document is disabled"
      : "Recovery document is not set up";
  const bannerDate = isOn
    ? backupStatus.recoveryPhrase.createdAt
      ? `Created ${formatDate(backupStatus.recoveryPhrase.createdAt)}`
      : null
    : backupStatus.recoveryPhrase.removedAt
      ? `Disabled ${formatDate(backupStatus.recoveryPhrase.removedAt)}`
      : null;

  const prompt = isComplete
    ? "Keep your recovery document in a safe, private place \u2014 with your important papers, in a safe, or with a trusted person."
    : isOn
      ? "Lost your recovery document, or worried it\u2019s in the wrong hands?"
      : isRemoved
        ? "If you lose this document, Legacy Made cannot restore your account."
        : "Your recovery document allows you to restore access to your account if you lose your device.";

  const modalError = generateMutationError?.message ?? pdfError;

  // Plans the current document doesn't open: from the document made in this
  // visit if there is one, else from the server's backup status.
  const uncoveredPlanIds = madeHere
    ? madeHere.uncoveredPlanIds
    : backupStatus.recoveryPhrase.uncoveredPlanIds;
  const coverageGapNotice = describeCoverageGap(
    ownedPlans.filter((plan) => uncoveredPlanIds.includes(plan.id)),
    backupStatus.recoveryPhrase.createdAt,
    madeHere !== null,
  );
  const deletedPlansNotice = describeDeletedPlansNotUpdated(
    deletedPlansNotUpdated,
  );

  return (
    <>
      <Stack.Screen options={{ title: "Create Recovery Document" }} />
      <ScrollView
        style={shared.container}
        contentContainerStyle={[
          shared.content,
          { paddingBottom: insets.bottom + spacing.xl },
        ]}
      >
        <View style={shared.statusBanner}>
          <Ionicons name={bannerIcon} size={22} color={bannerIconColor} />
          <View style={shared.statusBannerContent}>
            <Text style={shared.statusBannerTitle}>{bannerTitle}</Text>
            {bannerDate && (
              <Text style={shared.statusBannerDate}>{bannerDate}</Text>
            )}
          </View>
        </View>

        <Text style={shared.guidedPrompt}>{prompt}</Text>

        {error && (
          <View style={shared.errorCard}>
            <Ionicons name="alert-circle" size={16} color={colors.error} />
            <Text style={shared.errorText}>{error}</Text>
          </View>
        )}

        {isOn && coverageGapNotice && (
          <View style={shared.noticeCard}>
            <Ionicons
              name="information-circle-outline"
              size={20}
              color={colors.primary}
            />
            <Text style={shared.noticeText}>{coverageGapNotice}</Text>
          </View>
        )}

        {isOn ? (
          <>
            <Pressable
              style={({ pressed }) => [
                shared.optionCard,
                pressed && shared.optionCardPressed,
              ]}
              onPress={handleGenerateWithConfirmation}
              disabled={isGeneratePending}
              accessibilityRole="button"
              accessibilityLabel="Create a new recovery document"
            >
              <View style={shared.optionIcon}>
                {isGeneratePending ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Ionicons
                    name="refresh-outline"
                    size={22}
                    color={colors.primary}
                  />
                )}
              </View>
              <View style={shared.optionContent}>
                <Text style={shared.optionTitle}>Create a new one</Text>
                <Text style={shared.optionDescription}>
                  Your current document will stop working and you&apos;ll get a
                  new one to save in its place.
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={20}
                color={colors.textTertiary}
                style={shared.chevron}
              />
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                shared.optionCard,
                pressed && shared.optionCardPressed,
              ]}
              onPress={handleRemove}
              disabled={isDisablePending}
              accessibilityRole="button"
              accessibilityLabel="Disable recovery document permanently"
            >
              <View style={shared.optionIcon}>
                {isDisablePending ? (
                  <ActivityIndicator color={colors.error} />
                ) : (
                  <Ionicons
                    name="close-circle-outline"
                    size={22}
                    color={colors.error}
                  />
                )}
              </View>
              <View style={shared.optionContent}>
                <Text style={shared.optionTitle}>Disable it permanently</Text>
                <Text style={shared.optionDescription}>
                  Your current document will permanently stop working. No new
                  document will be created.
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={20}
                color={colors.textTertiary}
                style={shared.chevron}
              />
            </Pressable>
          </>
        ) : (
          <Pressable
            style={({ pressed }) => [
              shared.optionCard,
              pressed && shared.optionCardPressed,
            ]}
            onPress={
              isRemoved
                ? () => {
                    setIsRemoved(false);
                    handleGenerate();
                  }
                : handleGenerate
            }
            disabled={isGeneratePending}
            accessibilityRole="button"
            accessibilityLabel="Create recovery document"
          >
            <View style={shared.optionIcon}>
              {isGeneratePending ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <Ionicons
                  name="checkmark-circle-outline"
                  size={22}
                  color={colors.primary}
                />
              )}
            </View>
            <View style={shared.optionContent}>
              <Text style={shared.optionTitle}>Create Recovery Document</Text>
              <Text style={shared.optionDescription}>
                This document includes a QR code and recovery words you can
                print or store somewhere safe.
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.textTertiary}
              style={shared.chevron}
            />
          </Pressable>
        )}
      </ScrollView>

      {/* Recovery words modal */}
      <Modal
        visible={step === "words" && words !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handleDismissModal}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <Pressable
              style={styles.modalCloseButton}
              onPress={handleDismissModal}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close recovery document modal"
            >
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
            <Text style={styles.modalTitle}>Recovery Document</Text>
            <View style={styles.modalCloseButton} />
          </View>

          <ScrollView
            contentContainerStyle={[
              styles.modalContent,
              { paddingBottom: insets.bottom + spacing.xl },
            ]}
          >
            {/* Hero: save action */}
            <View style={styles.heroSection}>
              <View style={styles.heroIcon}>
                <Ionicons
                  name="document-text"
                  size={32}
                  color={colors.primary}
                />
              </View>
              <Text style={styles.modalHeading}>
                Save your recovery document
              </Text>
              <Text style={styles.heroBody}>
                This is the only way to recover your encrypted data if you lose
                access to your devices. Save or print this document and keep it
                somewhere safe.
              </Text>
            </View>

            {coverageGapNotice && (
              <View style={shared.noticeCard}>
                <Ionicons
                  name="information-circle-outline"
                  size={20}
                  color={colors.primary}
                />
                <Text style={shared.noticeText}>{coverageGapNotice}</Text>
              </View>
            )}

            {deletedPlansNotice && (
              <View style={shared.noticeCard}>
                <Ionicons
                  name="information-circle-outline"
                  size={20}
                  color={colors.primary}
                />
                <Text style={shared.noticeText}>{deletedPlansNotice}</Text>
              </View>
            )}

            {modalError && (
              <View style={shared.errorCard}>
                <Ionicons name="alert-circle" size={16} color={colors.error} />
                <Text style={shared.errorText}>{modalError}</Text>
              </View>
            )}

            <Pressable
              style={[
                styles.generateButton,
                isSavingPDF && styles.generateButtonDisabled,
              ]}
              onPress={handleGeneratePDF}
              disabled={isSavingPDF}
              accessibilityRole="button"
              accessibilityLabel="Save recovery document as PDF"
            >
              {isSavingPDF ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.generateButtonText}>
                  Save Recovery Document
                </Text>
              )}
            </Pressable>

            {/* Secondary: recovery words reference */}
            <View style={styles.wordsSectionDivider} />

            <Text style={styles.wordsSectionLabel}>YOUR RECOVERY WORDS</Text>
            <Text style={styles.wordsSectionDescription}>
              These 12 words are encoded in your recovery document. They&apos;re
              shown here for your reference.
            </Text>

            <View style={styles.wordsGrid}>
              {words?.map((word, index) => (
                <View key={index} style={styles.wordItem}>
                  <Text style={styles.wordNumber}>{index + 1}.</Text>
                  <Text style={styles.wordText}>{word}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  wordsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.md,
  },
  wordItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    width: "30%",
    paddingVertical: spacing.xs,
  },
  wordNumber: {
    fontFamily: typography.fontFamily.medium,
    fontSize: typography.sizes.caption,
    color: colors.textTertiary,
    width: 24,
    textAlign: "right",
  },
  wordText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.bodySmall,
    color: colors.textPrimary,
  },
  generateButton: {
    backgroundColor: colors.primary,
    borderRadius: 25,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  generateButtonDisabled: {
    opacity: 0.7,
  },
  generateButtonText: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.body,
    color: "#FFFFFF",
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHandle: {
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginTop: spacing.sm,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  modalCloseButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.titleMedium,
    color: colors.textPrimary,
  },
  modalContent: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  heroSection: {
    alignItems: "center",
    gap: spacing.md,
  },
  heroIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: `${colors.primary}12`,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  modalHeading: {
    fontFamily: typography.fontFamily.serifSemiBold,
    fontSize: typography.sizes.displayMedium,
    color: colors.textPrimary,
    textAlign: "center",
  },
  heroBody: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.body,
    color: colors.textSecondary,
    lineHeight: typography.sizes.body * typography.lineHeights.relaxed,
    textAlign: "center",
  },
  wordsSectionDivider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: spacing.sm,
  },
  wordsSectionLabel: {
    fontFamily: typography.fontFamily.semibold,
    fontSize: typography.sizes.label,
    color: colors.textTertiary,
    letterSpacing: 1,
  },
  wordsSectionDescription: {
    fontFamily: typography.fontFamily.regular,
    fontSize: typography.sizes.bodySmall,
    color: colors.textTertiary,
    lineHeight: typography.sizes.bodySmall * typography.lineHeights.normal,
  },
});
