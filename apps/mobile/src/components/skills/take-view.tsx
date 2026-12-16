import { Feather } from "@expo/vector-icons";
import { radius, spacing } from "@skillprove/shared/design";
import type { TakeableAssessment } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Alert, AppText, Badge, Button, Card, Chip, EmptyState, Modal, type Tone } from "../../components/ui";
import { QueryState } from "../../components/query-state";
import { takeableState, type TakeableState } from "@skillprove/shared";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n, useTheme } from "../../theme/preferences-provider";

/** The "Take a test" view of the Skills tab (Milestone 11a): what the Tests tab showed before. */
export function TakeView() {
  return <TakeableList />;
}

const openAttempt = (attemptId: string) => router.push({ pathname: "/take/attempt", params: { attemptId } });

/**
 * Published public assessments the candidate can take. An attempt in progress opens directly;
 * a new one asks first, because starting it starts the timer and uses an attempt.
 */
function TakeableList() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: queryKeys.takeable(locale), queryFn: client.listTakeableAssessments, retry: false });
  const [confirming, setConfirming] = useState<TakeableAssessment | null>(null);
  const start = useMutation({
    mutationFn: (assessmentId: string) => client.startAttempt(assessmentId),
    onSuccess: (attempt) => {
      setConfirming(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.takeable(locale) });
      openAttempt(attempt.id);
    },
  });

  function choose(item: TakeableAssessment) {
    const state = takeableState(item);
    if (state === "inProgress" && item.openAttemptId) openAttempt(item.openAttemptId);
    else if (state === "available") {
      start.reset();
      setConfirming(item);
    }
  }

  // A job's "Raise your fit" opens this view with ?assessmentId=: the same confirmation as pressing
  // Start here, never a silent start. The parameter is cleared once used.
  const { assessmentId } = useLocalSearchParams<{ assessmentId?: string }>();
  useEffect(() => {
    if (!assessmentId || !list.isSuccess) return;
    const item = list.data.items.find((i) => i.assessmentId === assessmentId);
    router.setParams({ assessmentId: undefined });
    if (item) choose(item);
  }, [assessmentId, list.isSuccess, list.data]);

  const header = (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("take.title")}
      </AppText>
      <AppText tone="mutedForeground">{t("take.description")}</AppText>
    </View>
  );

  if (!list.isSuccess) return <QueryState query={list} skeleton={[112, 112]} header={header} />;

  const items = list.data.items;
  return (
    <View style={styles.gap}>
      {header}
      {items.length === 0 ? (
        <EmptyState title={t("take.empty")} />
      ) : (
        items.map((item) => <TakeableCard key={item.assessmentId} item={item} onPress={() => choose(item)} />)
      )}
      <Modal
        visible={confirming !== null}
        onClose={() => setConfirming(null)}
        dismissible={false}
        title={t("take.confirmTitle")}
        description={confirming ? t("take.confirmBody", { max: confirming.maxAttempts }) : undefined}
        footer={
          <View style={styles.gap}>
            <Button label={t("take.start")} loading={start.isPending} onPress={() => confirming && start.mutate(confirming.assessmentId)} fullWidth />
            <Button label={t("common.cancel")} variant="outline" disabled={start.isPending} onPress={() => setConfirming(null)} fullWidth />
          </View>
        }
      >
        {confirming?.durationMinutes ? <AppText>{t("take.confirmDuration", { minutes: confirming.durationMinutes })}</AppText> : null}
        <AppText>{t("take.confirmKeepsRunning")}</AppText>
        {/* Decision 5: say who reads written answers before the candidate starts. */}
        {confirming && confirming.writtenQuestionCount > 0 && confirming.ownerCompanyName ? (
          <AppText>{t("take.writtenNotice", { company: confirming.ownerCompanyName })}</AppText>
        ) : null}
        {start.isError && <Alert tone="error" message={errorMessage(t, start.error)} />}
      </Modal>
    </View>
  );
}

const stateBadge: Record<TakeableState, { tone: Tone; key: "take.inProgress" | "take.noAttemptsLeft" } | null> = {
  inProgress: { tone: "info", key: "take.inProgress" },
  noAttemptsLeft: { tone: "neutral", key: "take.noAttemptsLeft" },
  available: null,
};

function TakeableCard({ item, onPress }: { item: TakeableAssessment; onPress: () => void }) {
  const { t } = useI18n();
  const state = takeableState(item);
  const badge = stateBadge[state];
  const { colors } = useTheme();
  return (
    <Card style={styles.card}>
      <View style={styles.titleRow}>
        <View style={[styles.tile, { backgroundColor: colors.secondary }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Feather name="clipboard" size={18} color={colors.primary} />
        </View>
        <AppText variant="h4" style={styles.flex}>
          {item.title}
        </AppText>
        {badge && <Badge tone={badge.tone} label={t(badge.key)} />}
      </View>
      {item.description && <AppText tone="mutedForeground">{item.description}</AppText>}
      {item.skills.length > 0 && (
        <View style={styles.wrap}>
          {item.skills.map((skill) => (
            <Badge key={skill.skillId} tone="info" label={skill.name} />
          ))}
        </View>
      )}
      <View style={styles.wrap}>
        <Chip icon="bar-chart-2" label={t(`passport.difficulty.${item.difficulty}`)} />
        <Chip icon="help-circle" label={t("take.questions", { count: item.questionCount })} />
        <Chip icon="clock" label={item.durationMinutes ? t("take.minutes", { minutes: item.durationMinutes }) : t("take.noTimeLimit")} />
      </View>
      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <AppText variant="bodySmall" tone="mutedForeground">
          {t("take.attempts", { used: item.attemptsUsed, max: item.maxAttempts })}
        </AppText>
        {state !== "noAttemptsLeft" && (
          <Button
            label={t(state === "inProgress" ? "take.continue" : "take.start")}
            accessibilityLabel={`${t(state === "inProgress" ? "take.continue" : "take.start")}: ${item.title}`}
            variant={state === "inProgress" ? "outline" : "glow"}
            onPress={onPress}
            fullWidth
          />
        )}
      </View>
    </Card>
  );
}


const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  card: { gap: spacing[3] },
  flex: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  tile: { width: 40, height: 40, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  footer: { gap: spacing[3], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing[3] },
});
