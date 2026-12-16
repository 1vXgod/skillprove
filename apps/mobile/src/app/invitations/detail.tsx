import { Feather } from "@expo/vector-icons";
import { ApiClientError } from "@skillprove/api-client";
import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { MyAssessmentInvitation, MyAssessmentInvitationDetail } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { InvitationStatusBadge } from "../../components/invitations";
import { OfflineNotice, QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Button, Card, Chip, EmptyState, Modal } from "../../components/ui";
import { invitationAction, previewLines } from "../../lib/invitations";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n, useTheme } from "../../theme/preferences-provider";

export default function InvitationScreen() {
  const { invitationId } = useLocalSearchParams<{ invitationId: string }>();
  return (
    <Screen showBack>
      <SignedInGate>
        <InvitationContent invitationId={invitationId ?? ""} />
      </SignedInGate>
    </Screen>
  );
}

const isNotFound = (error: unknown) => error instanceof ApiClientError && (error.code === "NOT_FOUND" || error.status === 404);
/** Errors after which the invitation has changed on the server, so the screen reads it again. */
const changedOnServer = (error: unknown) =>
  error instanceof ApiClientError && ["PREVIEW_CHANGED", "INVITATION_EXPIRED", "INVITATION_FINAL", "INVITATION_NOT_ACCEPTED"].includes(error.code);

/**
 * One assessment invitation (Milestone 12, slice 6). While pending: the preview of exactly what the
 * company will see, built from the API's preview, with the retake notice in its own box, then
 * Accept (which confirms that preview) or Decline. Once accepted: Start or Continue the usual take
 * flow. Afterwards: one sentence for each final state.
 */
function InvitationContent({ invitationId }: { invitationId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<"accept" | "decline" | null>(null);
  const detail = useQuery({
    queryKey: queryKeys.myAssessmentInvitation(invitationId, locale),
    queryFn: () => client.getMyAssessmentInvitation(invitationId),
    enabled: Boolean(invitationId),
    retry: false,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.myAssessmentInvitationsAll });
    void queryClient.invalidateQueries({ queryKey: queryKeys.nextStepsAll });
    void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
  };
  const onError = (error: unknown) => {
    if (changedOnServer(error)) refresh();
  };
  const accept = useMutation({
    mutationFn: (previewId: string) => client.acceptAssessmentInvitation(invitationId, previewId),
    onSuccess: () => {
      setConfirm(null);
      refresh();
    },
    onError: (error) => {
      setConfirm(null);
      onError(error);
    },
  });
  const decline = useMutation({
    mutationFn: () => client.declineAssessmentInvitation(invitationId),
    onSuccess: () => {
      setConfirm(null);
      refresh();
    },
    onError: (error) => {
      setConfirm(null);
      onError(error);
    },
  });
  const start = useMutation({
    mutationFn: () => client.startInvitedAttempt(invitationId),
    onSuccess: ({ attemptId }) => {
      refresh();
      router.push({ pathname: "/take/attempt", params: { attemptId } });
    },
    onError,
  });

  if (detail.isError && isNotFound(detail.error)) return <EmptyState icon="slash" title={t("myInvitations.notFound")} />;
  if (!detail.isSuccess) return <QueryState query={detail} skeleton={[64, 200, 96]} />;

  const invitation = detail.data;
  const company = invitation.company.name;
  const action = invitationAction(invitation);
  const deadline = formatDate(locale, new Date(invitation.deadline));
  const failed = [accept, decline, start].find((m) => m.isError);
  const paused = [accept, decline, start].some((m) => m.isPaused);

  return (
    <View style={styles.gap}>
      <View style={styles.gapSmall}>
        <AppText variant="h1" accessibilityRole="header">
          {invitation.assessment.title}
        </AppText>
        <AppText tone="mutedForeground">{t("myInvitations.detailTitle", { company })}</AppText>
        <InvitationStatusBadge status={invitation.status} />
      </View>

      {invitation.assessment.skills.length > 0 && (
        <View style={styles.gapSmall}>
          <AppText variant="label">{t("myInvitations.skillsLabel")}</AppText>
          <View style={styles.chips}>
            {invitation.assessment.skills.map((skill) => (
              <Chip key={skill.skillId} label={skill.name} />
            ))}
          </View>
        </View>
      )}

      <OfflineNotice visible={paused} />
      {failed && <Alert tone="error" message={errorMessage(t, failed.error)} />}

      {action === "answer" && invitation.preview ? (
        <Answer invitation={invitation} preview={invitation.preview} busy={accept.isPending || decline.isPending} onAccept={() => setConfirm("accept")} onDecline={() => setConfirm("decline")} />
      ) : action === "start" || action === "continue" ? (
        <View style={styles.gap}>
          <Alert tone="info" message={action === "start" ? t("myInvitations.accepted", { date: deadline }) : t("myInvitations.finishBy", { date: deadline })} />
          <Button label={t(action === "start" ? "myInvitations.start" : "myInvitations.continue")} icon="play" variant="glow" loading={start.isPending} onPress={() => start.mutate()} fullWidth />
        </View>
      ) : action === "scoring" ? (
        <Alert tone="info" message={t("myInvitations.scoring", { company })} />
      ) : (
        <Closed invitation={invitation} />
      )}

      <Modal
        visible={confirm !== null}
        onClose={() => !accept.isPending && !decline.isPending && setConfirm(null)}
        dismissible={false}
        title={t(confirm === "decline" ? "myInvitations.declineTitle" : "myInvitations.acceptTitle")}
        description={t(confirm === "decline" ? "myInvitations.declineBody" : "myInvitations.acceptBody", { company })}
        footer={
          <View style={styles.gapSmall}>
            {confirm === "decline" ? (
              <Button label={t("myInvitations.decline")} variant="destructive" loading={decline.isPending} onPress={() => decline.mutate()} fullWidth />
            ) : (
              <Button label={t("myInvitations.accept")} loading={accept.isPending} onPress={() => invitation.preview && accept.mutate(invitation.preview.previewId)} fullWidth />
            )}
            <Button label={t("common.cancel")} variant="outline" disabled={accept.isPending || decline.isPending} onPress={() => setConfirm(null)} fullWidth />
          </View>
        }
      />
    </View>
  );
}

/** The preview of what the company will see, the retake notice in its own box, and the two answers. */
function Answer({
  invitation,
  preview,
  busy,
  onAccept,
  onDecline,
}: {
  invitation: MyAssessmentInvitationDetail;
  preview: NonNullable<MyAssessmentInvitationDetail["preview"]>;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const company = invitation.company.name;
  return (
    <View style={styles.gap}>
      <Card style={styles.gapSmall}>
        <AppText variant="h3">{t("myInvitations.previewTitle", { company })}</AppText>
        <AppText variant="bodySmall" tone="mutedForeground">
          {t("myInvitations.previewNote")}
        </AppText>
        <View style={styles.lines}>
          {previewLines(t, preview.content, company).map((line) => (
            <View key={line.key} style={styles.line} accessible accessibilityLabel={`${line.text}. ${t(line.shared ? "myInvitations.shared" : "myInvitations.notShared")}`}>
              <Feather name={line.shared ? "check-circle" : "x-circle"} size={18} color={line.shared ? colors.success : colors.mutedForeground} />
              <AppText style={styles.flex}>{line.text}</AppText>
            </View>
          ))}
        </View>
      </Card>

      {/* The retake rule, as stored with the consent: kept in its own box so it is not missed. */}
      <Alert tone="warning" title={t("myInvitations.retakeTitle")} message={preview.content.retake.notice} />

      <AppText variant="bodySmall" tone="mutedForeground">
        {t("myInvitations.deadlineNote", { date: formatDate(locale, new Date(preview.content.deadline)) })}
      </AppText>

      <Button label={t("myInvitations.accept")} variant="glow" disabled={busy} onPress={onAccept} fullWidth />
      <Button label={t("myInvitations.decline")} variant="outline" disabled={busy} onPress={onDecline} fullWidth />
    </View>
  );
}

/** One sentence for an invitation with nothing left to do. */
function Closed({ invitation }: { invitation: MyAssessmentInvitation }) {
  const { t } = useI18n();
  const company = invitation.company.name;
  if (invitation.status === "COMPLETED") {
    return (
      <View style={styles.gap}>
        <Alert tone="success" message={t("myInvitations.state.COMPLETED", { company })} />
        <Button label={t("take.openPassport")} icon="award" variant="outline" onPress={() => router.push({ pathname: "/skills", params: { view: "passport" } })} fullWidth />
      </View>
    );
  }
  if (invitation.status === "ACCEPTED") return <Alert tone="info" message={t("myInvitations.state.attemptOver")} />;
  if (invitation.status === "DECLINED" || invitation.status === "EXPIRED" || invitation.status === "CANCELLED") {
    return <Alert tone="info" message={t(`myInvitations.state.${invitation.status}`, { company })} />;
  }
  return null;
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  gapSmall: { gap: spacing[2] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  lines: { gap: spacing[3], marginTop: spacing[2] },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  flex: { flex: 1 },
});
