import { Feather } from "@expo/vector-icons";
import { JOB_POST_STATUSES, JOB_STATUS_TONE, type JobPostStatus } from "@skillprove/shared";
import { controlHeights, radius, spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { JobPost } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Badge, Card, Chip, ChipGroup, EmptyState } from "../../components/ui";
import { jobLocation } from "../../lib/jobs";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n, useTheme } from "../../theme/preferences-provider";

export default function CompanyJobsScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <JobsContent />
      </SignedInGate>
    </Screen>
  );
}

/**
 * The company's jobs, drafts included, with a status filter. Read-only: one request for every
 * status, filtered here (the list is short). Writing, publishing and closing stay on the website.
 */
function JobsContent() {
  const { t } = useI18n();
  const client = useApiClient();
  const { companyId } = useLocalSearchParams<{ companyId: string }>();
  const [status, setStatus] = useState<JobPostStatus | "">("");
  const jobs = useQuery({ queryKey: queryKeys.companyJobs(companyId), queryFn: () => client.listCompanyJobs(companyId), retry: false });

  const header = (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("companyHub.jobs")}
      </AppText>
      <Alert tone="info" message={t("companyHub.jobsDescription")} />
      <ChipGroup
        label={t("jobs.list.filterStatus")}
        value={status}
        onChange={setStatus}
        options={[{ value: "" as const, label: t("jobs.list.filterAll") }, ...JOB_POST_STATUSES.map((s) => ({ value: s, label: t(`jobs.status.${s}`) }))]}
      />
    </View>
  );
  if (!jobs.isSuccess) return <QueryState query={jobs} skeleton={[120, 120]} header={header} />;
  const shown = jobs.data.filter((job) => status === "" || job.status === status);
  return (
    <View style={styles.gap}>
      {header}
      {jobs.data.length === 0 ? (
        <EmptyState icon="briefcase" title={t("companyHub.jobsEmpty")} />
      ) : shown.length === 0 ? (
        <AppText tone="mutedForeground">{t("companyHub.jobsEmptyFiltered")}</AppText>
      ) : (
        shown.map((job) => <JobRow key={job.id} job={job} companyId={companyId} />)
      )}
    </View>
  );
}

function JobRow({ job, companyId }: { job: JobPost; companyId: string }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const date = (iso: string) => formatDate(locale, new Date(iso));
  const when =
    job.status === "CLOSED" && job.closedAt
      ? t("jobs.list.closed", { date: date(job.closedAt) })
      : job.publishedAt
        ? t("jobs.list.published", { date: date(job.publishedAt) })
        : t("jobs.list.updated", { date: date(job.updatedAt) });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${job.title}, ${t(`jobs.status.${job.status}`)}`}
      onPress={() => router.push({ pathname: "/company/job", params: { companyId, jobId: job.id } })}
      style={({ pressed }) => [styles.touch, pressed && styles.pressed]}
    >
      <Card>
        <View style={styles.row}>
          <View style={styles.body}>
            <AppText variant="h4">{job.title}</AppText>
            <View style={styles.wrap}>
              <Badge tone={JOB_STATUS_TONE[job.status]} label={t(`jobs.status.${job.status}`)} />
              <Chip icon="map-pin" label={jobLocation(t, job)} />
              <Chip icon="briefcase" label={t(`employmentType.${job.employmentType}`)} />
            </View>
            <AppText variant="bodySmall" tone="mutedForeground">
              {t("jobs.list.requiredSkills", { count: job.skills.filter((s) => s.isRequired).length })} · {when}
            </AppText>
            {job.status === "PAUSED" && <Alert tone="info" message={t("jobs.notice.paused")} />}
          </View>
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} style={styles.chevron} />
        </View>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  touch: { minHeight: controlHeights.touch, borderRadius: radius.lg },
  pressed: { opacity: 0.85 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  body: { flex: 1, gap: spacing[2] },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  chevron: { alignSelf: "center" },
});
