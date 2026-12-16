import { Feather } from "@expo/vector-icons";
import { spacing } from "@skillprove/shared/design";
import { formatDate, type Locale, type Translate } from "@skillprove/shared/i18n";
import type { NextStepItem } from "@skillprove/validation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { isNewCandidate, nextStepRoute } from "../lib/next-steps";
import { queryKeys, useApiClient } from "../lib/use-api";
import { useI18n, useTheme } from "../theme/preferences-provider";
import { QueryState } from "./query-state";
import { AppText, Button, Card, CardHeader, EmptyState, IconTile, Separator, type IconName } from "./ui";

type Tone = "primary" | "success" | "warning" | "error" | "neutral";

/** Each item's icon, colour, text and the label of its action. */
function describe(t: Translate, locale: Locale, step: NextStepItem): { icon: IconName; tone: Tone; title: string; body: string; action: string } {
  switch (step.kind) {
    case "continueAttempt":
      return { icon: "clock", tone: "warning", title: t("nextSteps.continueTitle"), body: t("nextSteps.continueBody", { title: step.title }), action: t("nextSteps.continueAction") };
    case "assessmentInvitation":
      return {
        icon: "clipboard",
        tone: "primary",
        title: t("nextSteps.assessmentInvitationTitle", { company: step.companyName }),
        body: t("nextSteps.assessmentInvitationBody", { title: step.assessmentTitle, date: formatDate(locale, new Date(step.deadline)) }),
        action: t("nextSteps.assessmentInvitationAction"),
      };
    case "applicationUpdate":
      return {
        icon: step.status === "SHORTLISTED" ? "star" : "inbox",
        tone: step.status === "SHORTLISTED" ? "success" : "neutral",
        title: t(step.status === "SHORTLISTED" ? "nextSteps.shortlistedTitle" : "nextSteps.declinedTitle"),
        body: t("nextSteps.applicationBody"),
        action: t("nextSteps.open"),
      };
    case "companyInvitations":
      return { icon: "mail", tone: "primary", title: t("nextSteps.invitationsTitle", { count: step.count }), body: t("nextSteps.invitationsBody"), action: t("nextSteps.invitationsAction") };
    case "finishProfile":
      return { icon: "user", tone: "primary", title: t("nextSteps.profileTitle", { percent: step.percent }), body: t("nextSteps.profileBody", { item: t(`completeness.items.${step.item}`) }), action: t(`completeness.items.${step.item}`) };
    case "jobFit":
      return { icon: "briefcase", tone: "success", title: step.title, body: t("nextSteps.jobFitBody", { company: step.companyName, fit: step.fit }), action: t("nextSteps.jobFitAction") };
    case "raiseFit":
      return {
        icon: "trending-up",
        tone: "primary",
        title: t("nextSteps.raiseTitle", { gain: step.gain }),
        body: t("nextSteps.raiseBody", { assessment: step.assessmentTitle, skill: step.skillName, job: step.jobTitle }),
        action: t("nextSteps.raiseAction"),
      };
  }
}

/**
 * "What to do next" at the top of Home (Milestone 11a, slice 2): at most six items from
 * `GET /me/next-steps`, each opening its screen. A new candidate gets a welcome instead, and
 * nothing to do says so. Opening an application update marks its notification read.
 */
export function NextStepsCard() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const steps = useQuery({ queryKey: queryKeys.nextSteps(locale), queryFn: client.getNextSteps, retry: false });

  function open(step: NextStepItem) {
    if (step.kind === "applicationUpdate") {
      // Opening matters more than the read mark, so a failed mark does not block it.
      void client
        .markNotificationRead(step.notificationId)
        .catch(() => undefined)
        .finally(() => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
          void queryClient.invalidateQueries({ queryKey: queryKeys.nextStepsAll });
        });
    }
    router.push(nextStepRoute(step));
  }

  const header = <CardHeader title={t("nextSteps.title")} description={t("nextSteps.description")} />;
  if (!steps.isSuccess) {
    return (
      <Card>
        <QueryState query={steps} skeleton={[56, 56]} header={header} />
      </Card>
    );
  }

  if (isNewCandidate(steps.data)) {
    return (
      <Card>
        <EmptyState
          icon="user-plus"
          title={t("nextSteps.welcomeTitle")}
          description={t("nextSteps.welcomeBody")}
          action={<Button label={t("profile.createAction")} variant="glow" onPress={() => router.push("/profile/edit")} />}
        />
      </Card>
    );
  }

  if (steps.data.length === 0) {
    return (
      <Card>
        {header}
        <EmptyState icon="check-circle" title={t("nextSteps.emptyTitle")} description={t("nextSteps.emptyBody")} action={<Button label={t("nextSteps.emptyAction")} size="sm" variant="outline" onPress={() => router.push("/jobs")} />} />
      </Card>
    );
  }

  return (
    <Card style={styles.card}>
      <View style={styles.pad}>{header}</View>
      {steps.data.map((step, index) => (
        <View key={`${step.kind}-${index}`}>
          {index > 0 && <Separator />}
          <NextStepRow step={step} onOpen={() => open(step)} />
        </View>
      ))}
    </Card>
  );
}

function NextStepRow({ step, onOpen }: { step: NextStepItem; onOpen: () => void }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const { icon, tone, title, body, action } = describe(t, locale, step);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${body}`} accessibilityHint={action} onPress={onOpen}>
      {({ pressed }) => (
        <View style={[styles.row, pressed && { backgroundColor: colors.muted }]}>
          <IconTile icon={icon} tone={tone} size="sm" />
          <View style={styles.flex}>
            <AppText variant="label">{title}</AppText>
            <AppText variant="bodySmall" tone="mutedForeground">
              {body}
            </AppText>
          </View>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: 0, gap: 0, overflow: "hidden" },
  pad: { paddingHorizontal: spacing[5], paddingBottom: spacing[3] },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[5], paddingVertical: spacing[3], minHeight: spacing[12] },
  flex: { flex: 1, gap: spacing[1] },
});
