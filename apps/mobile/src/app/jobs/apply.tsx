import { ApiClientError } from "@skillprove/api-client";
import { spacing } from "@skillprove/shared/design";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { SharedProfile } from "../../components/jobs/applications";
import { FitBadge } from "../../components/jobs/job-card";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Button, Card, CardHeader, EmptyState, Modal } from "../../components/ui";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

function useApplyPreview(jobId: string) {
  const { locale } = useI18n();
  const client = useApiClient();
  return useQuery({ queryKey: queryKeys.applyPreview(jobId, locale), queryFn: () => client.getApplyPreview(jobId), retry: false });
}

const codeOf = (error: unknown) => (error instanceof ApiClientError ? error.code : null);

/**
 * Applying (Milestone 10, slice 6): exactly what the company will see and the fit it gets, then an
 * explicit confirmation. Applying shares that, for this application only (decided 2026-11-30). If
 * it changed since this preview, the API refuses and the preview is shown again.
 */
export default function ApplyScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const [confirming, setConfirming] = useState(false);
  const [changed, setChanged] = useState(false);
  return (
    <Screen showBack footer={<ApplyBar jobId={jobId} onApply={() => setConfirming(true)} />}>
      <SignedInGate>
        <PreviewContent jobId={jobId} changed={changed} />
        <ConfirmApply
          jobId={jobId}
          visible={confirming}
          onClose={() => setConfirming(false)}
          onChanged={() => {
            setConfirming(false);
            setChanged(true);
          }}
        />
      </SignedInGate>
    </Screen>
  );
}

function ApplyBar({ jobId, onApply }: { jobId: string; onApply: () => void }) {
  const { t } = useI18n();
  const preview = useApplyPreview(jobId);
  if (!preview.isSuccess) return null;
  return <Button label={t("applications.apply")} icon="send" variant="glow" disabled={preview.isFetching} onPress={onApply} fullWidth />;
}

function PreviewContent({ jobId, changed }: { jobId: string; changed: boolean }) {
  const { t } = useI18n();
  const preview = useApplyPreview(jobId);

  if (preview.isError && codeOf(preview.error) === "PROFILE_REQUIRED") {
    return (
      <EmptyState
        icon="user"
        title={t("errors.profileRequired")}
        action={<Button label={t("applications.profileRequiredAction")} size="sm" onPress={() => router.push("/profile/edit")} />}
      />
    );
  }
  if (preview.isError && codeOf(preview.error) === "NOT_FOUND") {
    return <EmptyState icon="slash" title={t("jobFeed.detail.notOpen")} description={t("jobFeed.detail.notOpenDescription")} />;
  }
  if (!preview.isSuccess) return <QueryState query={preview} skeleton={[80, 120, 320]} />;

  const { job, shown, fit } = preview.data;
  const company = job.company.name;
  return (
    <View style={styles.gap}>
      <View style={styles.gapSmall}>
        <AppText variant="h1" accessibilityRole="header">
          {t("applications.previewTitle", { title: job.title })}
        </AppText>
        <AppText tone="mutedForeground">{t("applications.previewIntro", { company })}</AppText>
      </View>
      {changed && <Alert tone="warning" message={t("applications.changed", { company })} />}
      <Card style={styles.gapSmall}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppText variant="h3">{t("applications.fitTitle", { company })}</AppText>
            <AppText variant="bodySmall" tone="mutedForeground">
              {t("applications.fitNote", { company })}
            </AppText>
          </View>
          <FitBadge fit={fit.fit} size="lg" />
        </View>
      </Card>
      <Card style={styles.gapSmall}>
        <CardHeader title={t("applications.sharedTitle", { company })} />
        <SharedProfile view={shown} />
      </Card>
    </View>
  );
}

function ConfirmApply({ jobId, visible, onClose, onChanged }: { jobId: string; visible: boolean; onClose: () => void; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const preview = useApplyPreview(jobId);
  const apply = useMutation({
    mutationFn: (previewId: string) => client.applyToJob(jobId, previewId),
    onSuccess: async (application) => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: queryKeys.myApplications }), queryClient.invalidateQueries({ queryKey: queryKeys.jobDetail(jobId, locale) })]);
      onClose();
      router.replace({ pathname: "/jobs/application", params: { applicationId: application.id } });
    },
    onError: (error) => {
      if (codeOf(error) === "PREVIEW_CHANGED") {
        // Show what the company would see now; the candidate confirms again.
        void preview.refetch();
        onChanged();
      }
      if (codeOf(error) === "ALREADY_APPLIED") void queryClient.invalidateQueries({ queryKey: queryKeys.myApplications });
    },
  });
  if (!preview.isSuccess) return null;
  const { job } = preview.data;
  return (
    <Modal
      visible={visible}
      onClose={() => !apply.isPending && onClose()}
      dismissible={false}
      title={t("applications.confirmTitle", { title: job.title })}
      description={t("applications.confirmBody", { company: job.company.name })}
      footer={
        <View style={styles.gapSmall}>
          <Button label={t("applications.confirm")} loading={apply.isPending} onPress={() => apply.mutate(preview.data.previewId)} fullWidth />
          <Button label={t("common.cancel")} variant="outline" disabled={apply.isPending} onPress={onClose} fullWidth />
        </View>
      }
    >
      {apply.isError && codeOf(apply.error) !== "PREVIEW_CHANGED" && <Alert tone="error" message={errorMessage(t, apply.error)} />}
    </Modal>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  gapSmall: { gap: spacing[2] },
  flex: { flex: 1, gap: spacing[1] },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
});
