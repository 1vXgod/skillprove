import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { MyAssessmentInvitation } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { INVITATION_STATUS_TONE, invitationRoute } from "../lib/invitations";
import { queryKeys, useApiClient } from "../lib/use-api";
import { useI18n } from "../theme/preferences-provider";
import { AppText, Badge, Card } from "./ui";

/** The candidate's assessment invitations (Milestone 12, slice 6). Shared by Profile, the list and the invitation screen. */
export function useMyAssessmentInvitations(enabled = true) {
  const client = useApiClient();
  const { locale } = useI18n();
  return useQuery({ queryKey: queryKeys.myAssessmentInvitations(locale), queryFn: client.listMyAssessmentInvitations, enabled, retry: false });
}

export function InvitationStatusBadge({ status }: { status: MyAssessmentInvitation["status"] }) {
  const { t } = useI18n();
  return <Badge tone={INVITATION_STATUS_TONE[status]} label={t(`myInvitations.status.${status}`)} />;
}

/** One invitation in the list. The whole card opens it. */
export function InvitationCard({ invitation }: { invitation: MyAssessmentInvitation }) {
  const { t, locale } = useI18n();
  const status = t(`myInvitations.status.${invitation.status}`);
  const deadline = formatDate(locale, new Date(invitation.deadline));
  const when =
    invitation.status === "PENDING"
      ? t("myInvitations.answerBy", { date: deadline })
      : invitation.status === "ACCEPTED"
        ? t("myInvitations.finishBy", { date: deadline })
        : t("myInvitations.receivedOn", { date: formatDate(locale, new Date(invitation.createdAt)) });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("myInvitations.open", { company: invitation.company.name, title: invitation.assessment.title, status })}
      onPress={() => router.push(invitationRoute(invitation.id))}
    >
      {({ pressed }) => (
        <Card style={[styles.card, pressed && styles.pressed]}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <AppText variant="h4">{invitation.assessment.title}</AppText>
              <AppText tone="mutedForeground">{invitation.company.name}</AppText>
            </View>
            <InvitationStatusBadge status={invitation.status} />
          </View>
          <AppText variant="caption" tone="mutedForeground">
            {when}
          </AppText>
        </Card>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing[2] },
  pressed: { opacity: 0.85 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  flex: { flex: 1, gap: spacing[1] },
});
