import { canWithdraw } from "@skillprove/shared";
import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { MyApplication } from "@skillprove/validation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ApplicationStatusBadge, useMyApplications } from "../../components/jobs/applications";
import { FitBadge, openJob } from "../../components/jobs/job-card";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Button, Card, EmptyState, Modal } from "../../components/ui";
import { applicationTimeline } from "../../lib/applications";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

export default function ApplicationScreen() {
  const { applicationId } = useLocalSearchParams<{ applicationId: string }>();
  return (
    <Screen showBack>
      <SignedInGate>
        <ApplicationContent applicationId={applicationId} />
      </SignedInGate>
    </Screen>
  );
}

/**
 * One of the candidate's applications (Milestone 10, slice 6): its status and dates, when the
 * profile was shared, the fit the company got, and Withdraw until it is declined or withdrawn.
 * Readable also once the job is closed or paused (decided 2026-11-30).
 */
function ApplicationContent({ applicationId }: { applicationId: string }) {
  const { t, locale } = useI18n();
  const list = useMyApplications();
  const [withdrawing, setWithdrawing] = useState(false);

  if (!list.isSuccess) return <QueryState query={list} skeleton={[80, 120, 96]} />;
  const application = list.data.find((a) => a.id === applicationId);
  if (!application) return <EmptyState icon="slash" title={t("applications.notFound")} />;

  const company = application.job.company.name;
  return (
    <View style={styles.gap}>
      <View style={styles.gapSmall}>
        <AppText variant="h1" accessibilityRole="header">
          {t("applications.title")}
        </AppText>
        <AppText variant="h4">{application.job.title}</AppText>
        <AppText tone="mutedForeground">{company}</AppText>
        <ApplicationStatusBadge status={application.status} />
      </View>

      <Card style={styles.gapSmall}>
        {applicationTimeline(t, locale, application).map((line) => (
          <AppText key={line}>{line}</AppText>
        ))}
        <AppText variant="bodySmall" tone="mutedForeground">
          {t("applications.sharedOn", { company, date: formatDate(locale, new Date(application.consentedAt)) })}
        </AppText>
      </Card>

      <Card style={styles.gapSmall}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppText variant="h3">{t("applications.fitGot", { company })}</AppText>
            <AppText variant="bodySmall" tone="mutedForeground">
              {t("applications.fitGotNote")}
            </AppText>
          </View>
          <FitBadge fit={application.fit} size="lg" />
        </View>
      </Card>

      {application.job.status === "OPEN" ? (
        <Button label={t("applications.viewJob")} icon="briefcase" variant="outline" onPress={() => openJob(application.job.id)} fullWidth />
      ) : (
        <Alert tone="info" message={t("applications.jobNotOpen")} />
      )}

      {canWithdraw(application.status) ? (
        <Button label={t("applications.withdraw")} variant="destructive" onPress={() => setWithdrawing(true)} fullWidth />
      ) : (
        <AppText variant="bodySmall" tone="mutedForeground">
          {t("applications.closed")}
        </AppText>
      )}
      <ConfirmWithdraw application={application} visible={withdrawing} onClose={() => setWithdrawing(false)} />
    </View>
  );
}

function ConfirmWithdraw({ application, visible, onClose }: { application: MyApplication; visible: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const withdraw = useMutation({
    mutationFn: () => client.withdrawApplication(application.id),
    onSuccess: (updated) => {
      queryClient.setQueryData<MyApplication[]>(queryKeys.myApplications, (list) => list?.map((a) => (a.id === updated.id ? updated : a)));
      void queryClient.invalidateQueries({ queryKey: queryKeys.myApplications });
      onClose();
    },
  });
  return (
    <Modal
      visible={visible}
      onClose={() => !withdraw.isPending && onClose()}
      dismissible={false}
      title={t("applications.withdrawTitle")}
      description={t("applications.withdrawBody", { company: application.job.company.name })}
      footer={
        <View style={styles.gapSmall}>
          <Button label={t("applications.withdraw")} variant="destructive" loading={withdraw.isPending} onPress={() => withdraw.mutate()} fullWidth />
          <Button label={t("common.cancel")} variant="outline" disabled={withdraw.isPending} onPress={onClose} fullWidth />
        </View>
      }
    >
      {withdraw.isError && <Alert tone="error" message={errorMessage(t, withdraw.error)} />}
    </Modal>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  gapSmall: { gap: spacing[2] },
  flex: { flex: 1, gap: spacing[1] },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
});
