import { ApiClientError } from "@skillprove/api-client";
import { Feather } from "@expo/vector-icons";
import { controlHeights, radius, spacing } from "@skillprove/shared/design";
import type { AttemptAnswer, AttemptQuestion, CandidateAttempt } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { ResultView } from "../../components/take/result-view";
import { Alert, AppText, Badge, Button, Card, Checkbox, EmptyState, Modal, Progress, RadioGroup, Skeleton, Textarea } from "../../components/ui";
import { OfflineNotice, QueryState } from "../../components/query-state";
import {
  answersToSubmit,
  formatCountdown,
  isAnswered,
  secondsLeft,
  toggleChoice,
  unansweredObjectiveCount,
  unansweredWrittenCount,
  writtenAnswerLength,
  type Answers,
} from "@skillprove/assessment-engine";
import { formatNumber } from "@skillprove/shared/i18n";
import { cleanUpDrafts, clearAnswers, loadAnswers, saveAnswers } from "../../lib/attempt-store";
import { invitationRoute } from "../../lib/invitations";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n, useTheme } from "../../theme/preferences-provider";
import { shadowStyle } from "../../theme/styles";

export default function AttemptScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <AttemptContent />
      </SignedInGate>
    </Screen>
  );
}

/** Back to where the attempt came from: the invitation for an invited attempt, otherwise the tests list. */
const backFrom = (attempt: CandidateAttempt) =>
  attempt.invitation ? router.replace(invitationRoute(attempt.invitation.id)) : router.replace({ pathname: "/skills", params: { view: "take" } });

function AttemptContent() {
  const client = useApiClient();
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const attempt = useQuery({
    queryKey: queryKeys.attempt(attemptId ?? ""),
    queryFn: () => client.getAttempt(attemptId as string),
    enabled: Boolean(attemptId),
    retry: false,
    // The questions do not change during an attempt; refetching would only cost data.
    staleTime: Infinity,
  });

  if (!attempt.isSuccess) return <QueryState query={attempt} skeleton={[32, 160]} />;
  if (attempt.data.status !== "IN_PROGRESS") return <Finished attempt={attempt.data} />;
  return <Taking attempt={attempt.data} />;
}

function Finished({ attempt }: { attempt: CandidateAttempt }) {
  const { t } = useI18n();
  // Answers saved on the phone are no use once the attempt is closed.
  useEffect(() => {
    void clearAnswers(attempt.id);
  }, [attempt.id]);
  if (attempt.status === "SUBMITTED") return <ResultView attemptId={attempt.id} title={attempt.title} invitationId={attempt.invitation?.id ?? null} />;
  const body = attempt.status === "EXPIRED" ? t("errors.attemptExpired") : undefined;
  return (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {attempt.title}
      </AppText>
      <EmptyState title={t("take.finishedTitle")} description={body} />
      <Button label={t(attempt.invitation ? "myInvitations.backToInvitation" : "take.backToList")} onPress={() => backFrom(attempt)} fullWidth />
    </View>
  );
}

/** The current time, updated every second, for the countdown. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * Taking an attempt: one question per screen, then a review, then submit. Answers stay on the
 * phone (in a draft file, a second after the last change and at once when the app goes to the
 * background) until submit, which deletes the draft. The countdown runs to the
 * server's deadline using the phone's clock, so a wrong phone clock shows the wrong time; the
 * server alone decides, and still accepts a submit for 30 seconds after the deadline.
 */
function Taking({ attempt }: { attempt: CandidateAttempt }) {
  const { t, locale } = useI18n();
  const { colors, theme } = useTheme();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const questions = attempt.questions;
  const [answers, setAnswers] = useState<Answers>({});
  const [loaded, setLoaded] = useState(false);
  const [index, setIndex] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const autoSubmitted = useRef(false);
  const left = secondsLeft(attempt.expiresAt, useNow());

  useEffect(() => {
    let active = true;
    void loadAnswers(attempt.id, questions).then((saved) => {
      if (!active) return;
      setAnswers(saved);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [attempt.id, questions]);

  // Drafts of attempts that are over, left by a crash or an older version, are removed here.
  useEffect(() => {
    void cleanUpDrafts(attempt.id);
  }, [attempt.id]);

  const [saved, setSaved] = useState(true);
  const latest = useRef(answers);
  useEffect(() => {
    latest.current = answers;
  }, [answers]);
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => void saveAnswers(attempt.id, questions, answers).then(setSaved), 1000);
    return () => clearTimeout(timer);
  }, [loaded, attempt.id, questions, answers]);
  // Leaving the app saves at once, since iOS may close it in the background.
  useEffect(() => {
    if (!loaded) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") void saveAnswers(attempt.id, questions, latest.current).then(setSaved);
    });
    return () => subscription.remove();
  }, [loaded, attempt.id, questions]);

  const submit = useMutation({
    mutationFn: () => client.submitAttempt(attempt.id, answersToSubmit(answers)),
    onSuccess: (submitted) => {
      void clearAnswers(attempt.id);
      setConfirming(false);
      queryClient.setQueryData(queryKeys.attempt(attempt.id), submitted);
      void queryClient.invalidateQueries({ queryKey: queryKeys.takeable(locale) });
      // An invited attempt moves its invitation on, and "what to do next" with it.
      void queryClient.invalidateQueries({ queryKey: queryKeys.myAssessmentInvitationsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.nextStepsAll });
    },
    onError: (error) => {
      setConfirming(false);
      // Expired or already submitted: nothing to retry, so show the attempt as it now is.
      if (error instanceof ApiClientError && (error.code === "ATTEMPT_EXPIRED" || error.code === "CONFLICT")) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.attempt(attempt.id) });
      }
    },
  });

  // When time runs out, send what there is. The server's grace period covers the delay.
  useEffect(() => {
    if (left === 0 && loaded && !autoSubmitted.current) {
      autoSubmitted.current = true;
      submit.mutate();
    }
  }, [left, loaded, submit]);

  const answer = (questionId: string, value: AttemptAnswer) => setAnswers((current) => ({ ...current, [questionId]: value }));

  if (!loaded) return <Skeleton height={160} />;

  const header = (
    <View style={styles.gap}>
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <AppText variant="h4">{attempt.title}</AppText>
          {attempt.invitation && (
            <AppText variant="caption" tone="mutedForeground">
              {t("myInvitations.forCompany", { company: attempt.invitation.companyName })}
            </AppText>
          )}
        </View>
        {left !== null && (
          <View
            accessible
            accessibilityLabel={t("take.timeLeft", { time: formatCountdown(left) })}
            accessibilityLiveRegion={left <= 60 ? "polite" : "none"}
            style={[styles.timer, { backgroundColor: left <= 60 ? colors.warningSubtle : colors.surface }, shadowStyle("card", theme)]}
          >
            <Feather name="clock" size={14} color={left <= 60 ? colors.warning : colors.foreground} />
            <AppText variant="label" style={{ color: left <= 60 ? colors.warning : colors.foreground, fontVariant: ["tabular-nums"] }}>
              {formatCountdown(left)}
            </AppText>
          </View>
        )}
      </View>
      <AppText variant="bodySmall" tone="mutedForeground">
        {t("take.answeredProgress", { answered: questions.filter((q) => isAnswered(answers[q.id])).length, total: questions.length })}
      </AppText>
      {autoSubmitted.current && submit.isPending && <Alert tone="info" message={t("take.timeUp")} />}
      {submit.isError && <Alert tone="error" message={errorMessage(t, submit.error)} />}
      {/* A submit sent offline waits and goes out when the connection returns. */}
      <OfflineNotice visible={submit.isPaused} />
    </View>
  );

  const confirm = (
    <Modal
      visible={confirming}
      onClose={() => setConfirming(false)}
      dismissible={false}
      title={t("take.submitConfirmTitle")}
      description={t("take.submitConfirmBody")}
      footer={
        <View style={styles.gap}>
          <Button label={t("take.submit")} loading={submit.isPending} onPress={() => submit.mutate()} fullWidth />
          <Button label={t("common.cancel")} variant="outline" disabled={submit.isPending} onPress={() => setConfirming(false)} fullWidth />
        </View>
      }
    >
      <View style={styles.gapSmall}>
        {unansweredObjectiveCount(questions, answers) > 0 && (
          <Alert tone="warning" message={t("take.submitUnanswered", { count: unansweredObjectiveCount(questions, answers) })} />
        )}
        {unansweredWrittenCount(questions, answers) > 0 && (
          <Alert tone="warning" message={t("take.submitUnansweredWritten", { count: unansweredWrittenCount(questions, answers) })} />
        )}
      </View>
    </Modal>
  );

  if (reviewing) {
    return (
      <View style={styles.gap}>
        {header}
        <AppText variant="h2" accessibilityRole="header">
          {t("take.reviewTitle")}
        </AppText>
        <AppText tone="mutedForeground">{t("take.reviewBody")}</AppText>
        {questions.map((q, i) => {
          const done = isAnswered(answers[q.id]);
          return (
            <Pressable
              key={q.id}
              accessibilityRole="button"
              accessibilityLabel={`${t("take.questionOf", { current: i + 1, total: questions.length })}, ${t(done ? "take.answered" : "take.notAnswered")}`}
              onPress={() => {
                setIndex(i);
                setReviewing(false);
              }}
            >
              <Card style={styles.reviewRow}>
                <View style={styles.flex}>
                  <AppText variant="label">{t("take.questionOf", { current: i + 1, total: questions.length })}</AppText>
                  <AppText variant="bodySmall" tone="mutedForeground" numberOfLines={2}>
                    {q.prompt}
                  </AppText>
                </View>
                <Badge tone={done ? "success" : "warning"} label={t(done ? "take.answered" : "take.notAnswered")} />
              </Card>
            </Pressable>
          );
        })}
        <Button label={t("take.submit")} variant="glow" disabled={submit.isPending} onPress={() => setConfirming(true)} fullWidth />
        {confirm}
      </View>
    );
  }

  const question = questions[index];
  if (!question) return null;
  const last = index === questions.length - 1;
  return (
    <View style={styles.gap}>
      {header}
      <View style={styles.gapSmall}>
        <AppText variant="label" tone="mutedForeground">
          {t("take.questionOf", { current: index + 1, total: questions.length })}
        </AppText>
        <Progress value={((index + 1) / questions.length) * 100} label={t("take.questionOf", { current: index + 1, total: questions.length })} />
      </View>
      <Card>
        <QuestionView key={question.id} question={question} value={answers[question.id]} saved={saved} onAnswer={(value) => answer(question.id, value)} />
      </Card>
      <View style={styles.navRow}>
        <View style={styles.flex}>
          <Button label={t("take.previous")} variant="outline" icon="arrow-left" disabled={index === 0} onPress={() => setIndex(index - 1)} fullWidth />
        </View>
        <View style={styles.flex}>
          {last ? (
            <Button label={t("take.review")} variant="glow" onPress={() => setReviewing(true)} fullWidth />
          ) : (
            <Button label={t("take.next")} icon="arrow-right" onPress={() => setIndex(index + 1)} fullWidth />
          )}
        </View>
      </View>
      {confirm}
    </View>
  );
}

function QuestionView({
  question,
  value,
  saved,
  onAnswer,
}: {
  question: AttemptQuestion;
  value: AttemptAnswer | undefined;
  saved: boolean;
  onAnswer: (value: AttemptAnswer) => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const prompt = (
    <AppText variant="h3" accessibilityRole="header">
      {question.prompt}
    </AppText>
  );
  switch (question.kind) {
    case "short_answer":
    case "scenario":
      return (
        <View style={styles.gap}>
          {question.kind === "scenario" && (
            <View style={[styles.scenario, { backgroundColor: colors.muted }]}>
              <AppText variant="label" tone="mutedForeground">
                {t("take.writtenScenario")}
              </AppText>
              <AppText>{question.scenario}</AppText>
            </View>
          )}
          {prompt}
          <AppText tone="mutedForeground">{t("take.writtenInstruction")}</AppText>
          <WrittenAnswer max={question.maxChars} value={typeof value === "string" ? value : ""} saved={saved} onChange={onAnswer} />
        </View>
      );
    case "multiple_choice":
      return (
        <View style={styles.gap}>
          {prompt}
          <AppText tone="mutedForeground">{t("take.selectOne")}</AppText>
          <RadioGroup
            card
            label={question.prompt}
            options={question.choices.map((c) => ({ value: c.id, label: c.text }))}
            value={typeof value === "string" ? value : ""}
            onChange={(choiceId) => onAnswer(choiceId)}
          />
        </View>
      );
    case "true_false":
      return (
        <View style={styles.gap}>
          {prompt}
          <AppText tone="mutedForeground">{t("take.selectOne")}</AppText>
          <RadioGroup
            card
            label={question.prompt}
            options={[
              { value: "true", label: t("take.answerTrue") },
              { value: "false", label: t("take.answerFalse") },
            ]}
            value={typeof value === "boolean" ? String(value) : ""}
            onChange={(choice) => onAnswer(choice === "true")}
          />
        </View>
      );
    case "multiple_select":
      return (
        <View style={styles.gap}>
          {prompt}
          <AppText tone="mutedForeground">{t("take.selectAll")}</AppText>
          {question.choices.map((c) => (
            <Checkbox
              key={c.id}
              card
              label={c.text}
              checked={Array.isArray(value) && value.includes(c.id)}
              onChange={() => onAnswer(toggleChoice(question, value, c.id))}
            />
          ))}
        </View>
      );
  }
}

/**
 * A written answer: the text box, the count against the limit (counted as the server counts it,
 * after cleaning) and whether the draft is saved. The box stops input at the limit, so an answer is
 * never cut short later. VoiceOver hears the count only near and at the limit.
 */
function WrittenAnswer({ max, value, saved, onChange }: { max: number; value: string; saved: boolean; onChange: (value: string) => void }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const count = writtenAnswerLength(value);
  const near = count >= max * 0.9;
  const counter = t("take.writtenCounter", { count: formatNumber(locale, count), max: formatNumber(locale, max) });
  return (
    <View style={styles.gapSmall}>
      <Textarea label={t("take.writtenLabel")} placeholder={t("take.writtenPlaceholder")} value={value} maxLength={max} onChangeText={onChange} />
      <View style={styles.counterRow}>
        <AppText
          variant="bodySmall"
          accessibilityLiveRegion={near ? "polite" : "none"}
          accessibilityLabel={count >= max ? counter : near ? t("take.writtenNearLimit") : counter}
          style={{ color: near ? colors.warning : colors.mutedForeground, fontVariant: ["tabular-nums"] }}
        >
          {counter}
        </AppText>
        {saved && value ? (
          <AppText variant="bodySmall" tone="mutedForeground">
            {t("take.draftSaved")}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scenario: { gap: spacing[1], borderRadius: radius.lg, padding: spacing[4] },
  counterRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: spacing[2] },
  gap: { gap: spacing[4] },
  gapSmall: { gap: spacing[2] },
  flex: { flex: 1 },
  timer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[1.5],
    borderRadius: radius.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1.5],
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  navRow: { flexDirection: "row", gap: spacing[3] },
  reviewRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], minHeight: controlHeights.touch },
});
