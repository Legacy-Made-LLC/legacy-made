/**
 * Guided planning: swipe cards, then one step at a time.
 *
 * Opened only by a tap on Home. The answers, the next step and every rule
 * come from lib/guidance. This screen decides only what is on screen.
 *
 * go=cards  swipe the next few cards
 * go=check  what's already saved, before asking anything
 * go=checkin  is what was finished a while ago still right?
 * go=words  whose words a wish is in, from the whole plan page
 * go=look   "Not sure": go and look, or bring it up with the person it's for
 * go=done   back from a form's Done button (key, item, at)
 */

import { useAuth } from "@clerk/expo";
import {
  Redirect,
  Stack,
  type Href,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { TaskProgressData } from "@/api/types";
import { CheckInScreen } from "@/components/guidance/CheckInScreen";
import { ReminderQuestion } from "@/components/guidance/ReminderQuestion";
import { SwipeCards } from "@/components/guidance/SwipeCards";
import {
  AskScreen,
  CheckScreen,
  LookScreen,
  NextScreen,
  StartScreen,
  WordsScreen,
} from "@/components/guidance/StepScreens";
import { colors, spacing } from "@/constants/theme";
import { usePlan } from "@/data/PlanProvider";
import { useGuideMemory } from "@/hooks/guidance/useGuideMemory";
import { useGuidePlan } from "@/hooks/guidance/useGuidePlan";
import {
  isSame,
  useGuideSave,
  type GuideChange,
} from "@/hooks/guidance/useGuideSave";
import { useReminderQuestion } from "@/hooks/guidance/useReminderQuestion";
import { useStepOpener } from "@/hooks/guidance/useStepOpener";
import { toast } from "@/hooks/useToast";
import { missingToFinish } from "@/lib/finishItem";
import { isTask } from "@/lib/guidance/catalog";
import {
  canMarkWords,
  dueForReview,
  enoughForNow,
  isCaring,
  nextDeck,
  rankSteps,
  swipe,
  viewTask,
  type Deck,
  type GuideRecord,
  type NextStep,
  type PlanSnapshot,
  type Swipe,
  type WhoseWords,
} from "@/lib/guidance/engine";
import { GUIDED_PLANNING } from "@/lib/guidance/flag";
import { newPath, pathWith } from "@/lib/guidance/path";
import { NO_NAME } from "@/lib/guidance/person";
import { sectionRoute } from "@/lib/guidance/routes";

const HOME: Href = "/(app)/(tabs)/home";

export default function GuideRoute() {
  const { isReadOnly, planId } = usePlan();
  // People who can only view are never asked anything.
  if (!GUIDED_PLANNING || isReadOnly) return <Redirect href={HOME} />;
  return <GuideScreen key={planId} />;
}

type Stage =
  | { on: "waiting" }
  | { on: "cards"; deck: Deck; index: number; stopsEarly: boolean }
  | { on: "start"; early: boolean }
  | { on: "look"; key: string }
  | { on: "next"; key: string; lookingLater: boolean }
  | { on: "check" }
  | { on: "checkin"; keys: string[]; index: number }
  | { on: "words"; key: string }
  | { on: "remind" };

interface Undo {
  key: string;
  answer: GuideRecord | undefined;
  status: TaskProgressData | undefined;
  wasStatus: boolean;
}

/** What they did on this screen, until the saved copy catches up. */
interface Recent {
  records: PlanSnapshot["records"];
  progress: PlanSnapshot["progress"];
}
const NOTHING_RECENT: Recent = { records: {}, progress: {} };

function GuideScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { userId } = useAuth();
  const params = useLocalSearchParams<{
    go?: string;
    key?: string;
    item?: string;
    at?: string;
  }>();
  const { status, snapshot, refreshItems } = useGuidePlan();
  const { path, setPath, setReviewed } = useGuideMemory();
  const openStep = useStepOpener();
  const reminders = useReminderQuestion();

  const [stage, setStage] = useState<Stage>({ on: "waiting" });
  const [history, setHistory] = useState<Undo[]>([]);
  const [recent, setRecent] = useState<Recent>(NOTHING_RECENT);
  const [tried, setTried] = useState<string[]>([]);
  // A change that couldn't be saved mustn't go on looking saved here.
  const forget = useCallback(
    (change: GuideChange) =>
      setRecent((r) => {
        const part = change.kind === "answer" ? "records" : "progress";
        if (!isSame(r[part][change.task], change.value)) return r; // changed since
        const kept = Object.entries(r[part]).filter(
          ([key]) => key !== change.task,
        );
        return { ...r, [part]: Object.fromEntries(kept) };
      }),
    [],
  );
  const { save, finishItem } = useGuideSave(forget);

  const s = useMemo<PlanSnapshot>(
    () => ({
      ...snapshot,
      records: { ...snapshot.records, ...recent.records },
      progress: { ...snapshot.progress, ...recent.progress },
    }),
    [snapshot, recent],
  );

  const goHome = useCallback(() => {
    if (router.canDismiss()) router.dismissTo(HOME);
    else router.replace(HOME);
  }, [router]);

  /** Stopping for the day. The reminder question comes here, once. */
  const stop = () => {
    if (!reminders.shouldAsk) {
      goHome();
      return;
    }
    reminders.markAsked();
    setStage({ on: "remind" });
  };

  // ── Saving ────────────────────────────────────────────────────────────────

  const saveAnswer = (key: string, value: GuideRecord | undefined) => {
    setRecent((r) => ({ ...r, records: { ...r.records, [key]: value } }));
    save({ kind: "answer", task: key, value });
  };
  const saveWords = (key: string, words: WhoseWords) =>
    saveAnswer(key, {
      ...s.records[key],
      words,
      wordsFor: s.items[key]?.[0]?.updatedAt,
    });
  const saveStatus = (key: string, value: TaskProgressData | undefined) => {
    setRecent((r) => ({ ...r, progress: { ...r.progress, [key]: value } }));
    save({ kind: "status", task: key, value });
  };

  // ── Moving around ─────────────────────────────────────────────────────────

  const showCards = useCallback(
    (now: PlanSnapshot) => {
      const deck = nextDeck(now);
      setHistory([]);
      setTried([]);
      if (deck)
        setStage({
          on: "cards",
          deck,
          index: 0,
          // A set that already stopped early is "a few we skipped": ask them all.
          stopsEarly: !enoughForNow(deck.id, now),
        });
      else if (rankSteps(now).length > 0)
        setStage({ on: "start", early: false });
      else goHome();
    },
    [goHome],
  );

  // Where the link that opened this screen leads. Runs once per link: once
  // the plan is ready, and again for each "Done".
  const link = `${params.go ?? ""}|${params.key ?? ""}|${params.at ?? ""}`;
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (status !== "ready" || handled.current === link) return;
    handled.current = link;
    const key = params.key ?? "";

    if (params.go === "done" && isTask(key)) {
      setStage({ on: "waiting" });
      void (async () => {
        let items = await refreshItems();
        if (!items) {
          // No signal. What they typed is in the form's hands; don't guess.
          toast.error({
            message:
              "We couldn't check your plan just now. Try again in a bit.",
          });
          goHome();
          return;
        }
        const item = items[key]?.find((i) => i.id === params.item);
        // One that doesn't say what it is yet stays a draft.
        if (
          item?.completionStatus === "draft" &&
          !missingToFinish(key, item)
        ) {
          await finishItem(key, item.id);
          items = (await refreshItems()) ?? items;
        }
        setRecent(NOTHING_RECENT);
        setTried((keys) => [...keys, key]);
        // They tapped Done without writing anything: nothing to celebrate.
        setStage(
          (items[key]?.length ?? 0) > 0
            ? { on: "next", key, lookingLater: false }
            : { on: "start", early: false },
        );
      })();
      return;
    }
    if (params.go === "look" && isTask(key)) setStage({ on: "look", key });
    else if (params.go === "words" && isTask(key)) {
      if (canMarkWords(key, snapshot)) setStage({ on: "words", key });
      else goHome();
    } else if (params.go === "check") setStage({ on: "check" });
    else if (params.go === "checkin") {
      const keys = dueForReview(snapshot);
      if (keys.length > 0) setStage({ on: "checkin", keys, index: 0 });
      else goHome();
    } else showCards(snapshot);
  }, [
    finishItem,
    goHome,
    link,
    params.go,
    params.item,
    params.key,
    refreshItems,
    showCards,
    snapshot,
    status,
  ]);

  // Back from a form with the header arrow, or from inviting someone.
  const isAway = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!isAway.current) return;
      isAway.current = false;
      void refreshItems().then(() => setRecent(NOTHING_RECENT));
    }, [refreshItems]),
  );
  const contacts = snapshot.items["family.access"]?.length ?? 0;
  const [contactsBefore, setContactsBefore] = useState<number | null>(null);
  useEffect(() => {
    if (contactsBefore === null || contacts <= contactsBefore) return;
    setContactsBefore(null);
    setStage({ on: "next", key: "family.access", lookingLater: false });
  }, [contacts, contactsBefore]);

  const startStep = (step: Pick<NextStep, "key" | "action">) => {
    if (step.action === "check" || step.action === "ask") {
      setPath(pathWith(path, step.key, s));
      setStage({ on: "look", key: step.key });
      return;
    }
    isAway.current = true;
    setContactsBefore(step.key === "family.access" ? contacts : null);
    openStep(step, s, { path, setPath });
  };

  // ── Cards ─────────────────────────────────────────────────────────────────

  const answerCard = (key: string, answer: Swipe) => {
    if (stage.on !== "cards") return;
    const result = swipe(key, answer, s, userId ?? "");
    if (result.confirm) return; // these cards aren't offered; nothing to do

    const after: PlanSnapshot = {
      ...s,
      records: { ...s.records, [key]: result.record ?? s.records[key] },
      progress: { ...s.progress, [key]: result.progress ?? s.progress[key] },
    };
    if (result.progress) saveStatus(key, result.progress);
    else saveAnswer(key, result.record);
    setHistory((h) => [
      ...h,
      {
        key,
        answer: result.undo.record,
        status: result.undo.progress,
        wasStatus: !!result.progress,
      },
    ]);

    const isLast = stage.index + 1 >= stage.deck.keys.length;
    const early =
      !isLast && stage.stopsEarly && enoughForNow(stage.deck.id, after);
    if (!isLast && !early) {
      setStage({ ...stage, index: stage.index + 1 });
      return;
    }
    const steps = newPath(after);
    setPath(steps);
    if (steps.length > 0) setStage({ on: "start", early });
    else goHome();
  };

  const undoCard = () => {
    const last = history[history.length - 1];
    if (!last || stage.on !== "cards") return;
    if (last.wasStatus) saveStatus(last.key, last.status);
    else saveAnswer(last.key, last.answer);
    setHistory((h) => h.slice(0, -1));
    setStage({ ...stage, index: Math.max(0, stage.index - 1) });
  };

  // ── What's on screen ──────────────────────────────────────────────────────

  const steps = rankSteps(s).slice(0, 3);
  let content: React.ReactNode = (
    <View style={styles.waiting}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );

  if (stage.on === "cards") {
    content = (
      <SwipeCards
        s={s}
        title={stage.deck.title}
        keys={stage.deck.keys}
        index={stage.index}
        canUndo={history.length > 0}
        onAnswer={answerCard}
        onUndo={undoCard}
        onClose={goHome}
      />
    );
  } else if (stage.on === "start" && steps.length > 0) {
    content = (
      <StartScreen
        s={s}
        steps={steps}
        early={stage.early}
        onStep={startStep}
        onLater={() => {
          const [first] = steps;
          const record = s.records[first.key];
          saveAnswer(first.key, {
            ...record,
            skips: (record?.skips ?? 0) + 1,
            skippedAt: new Date().toISOString(),
          });
          goHome();
        }}
      />
    );
  } else if (stage.on === "look") {
    const { key } = stage;
    const writeItDown = () => startStep({ key, action: "add" });
    const later = () => {
      saveAnswer(key, {
        ...s.records[key],
        askingSince: new Date().toISOString(),
      });
      setStage({ on: "next", key, lookingLater: true });
    };
    content = isCaring(s) ? (
      <AskScreen
        stepKey={key}
        name={s.name ?? NO_NAME}
        onTalked={writeItDown}
        onLater={later}
      />
    ) : (
      <LookScreen stepKey={key} onFound={writeItDown} onLater={later} />
    );
  } else if (stage.on === "next") {
    content = (
      <NextScreen
        s={s}
        stepKey={stage.key}
        lookingLater={stage.lookingLater}
        path={pathWith(path, stage.key, s)}
        tried={tried}
        hasCards={nextDeck(s) !== null}
        onToggleComplete={(key, complete) =>
          saveStatus(
            key,
            complete
              ? { status: "complete", completedAt: new Date().toISOString() }
              : { status: "in_progress" },
          )
        }
        onWords={saveWords}
        onStep={startStep}
        onCards={() => showCards(s)}
        onStop={stop}
      />
    );
  } else if (stage.on === "check") {
    content = (
      <CheckScreen
        s={s}
        onLater={goHome}
        onReopen={(key) =>
          saveStatus(
            key,
            viewTask(key, s).evidence.count > 0
              ? { status: "in_progress" }
              : undefined,
          )
        }
        onContinue={(keys) => {
          const completedAt = new Date().toISOString();
          const complete = { status: "complete" as const, completedAt };
          for (const key of keys) saveStatus(key, complete);
          setReviewed();
          showCards({
            ...s,
            progress: {
              ...s.progress,
              ...Object.fromEntries(keys.map((key) => [key, complete])),
            },
          });
        }}
      />
    );
  } else if (stage.on === "checkin") {
    const { keys, index } = stage;
    const key = keys[index];
    const isLast = index + 1 >= keys.length;
    const putOff = (k: string) =>
      saveAnswer(k, {
        ...s.records[k],
        skippedAt: new Date().toISOString(),
      });
    content = (
      <CheckInScreen
        key={key}
        s={s}
        stepKey={key}
        index={index}
        total={keys.length}
        onRight={() => {
          saveAnswer(key, {
            ...s.records[key],
            checkedAt: new Date().toISOString(),
          });
          if (isLast) goHome();
          else setStage({ ...stage, index: index + 1 });
        }}
        onChanged={() => {
          // The edit itself is what counts. Without one, ask again in a while.
          putOff(key);
          const section = sectionRoute(key) as Href;
          if (isLast) {
            router.replace(section);
            return;
          }
          // The next one is waiting when they come back
          isAway.current = true;
          setStage({ ...stage, index: index + 1 });
          router.push(section);
        }}
        onLater={() => {
          keys.slice(index).forEach(putOff);
          goHome();
        }}
      />
    );
  } else if (stage.on === "words") {
    content = (
      <WordsScreen
        s={s}
        stepKey={stage.key}
        onWords={saveWords}
        onDone={() => (router.canGoBack() ? router.back() : goHome())}
      />
    );
  } else if (stage.on === "remind") {
    content = (
      <ReminderQuestion
        saved={reminders.saved}
        opensSettings={reminders.opensSettings}
        onAccept={(frequency) => {
          void reminders.accept(frequency).then(goHome);
        }}
        onDecline={() => {
          reminders.decline();
          goHome();
        }}
      />
    );
  }

  const nothingToShow =
    status === "error" || (stage.on === "start" && steps.length === 0);
  if (nothingToShow) return <Redirect href={HOME} />;

  return (
    <View
      style={[styles.screen, { paddingBottom: insets.bottom + spacing.sm }]}
    >
      {/* Swiping a card right must not also swipe the whole screen away */}
      <Stack.Screen
        options={{
          headerShown: false,
          gestureEnabled: stage.on !== "cards",
        }}
      />
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: spacing.sm,
  },
  waiting: { flex: 1, alignItems: "center", justifyContent: "center" },
});
