import { JOB_STATUS_TONE } from "@skillprove/shared";
import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Badge, Card, CardHeader, Chip, Separator } from "../../components/ui";
import { jobLocation, jobSalary } from "../../lib/jobs";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

export default function CompanyJobScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <JobContent />
      </SignedInGate>
    </Screen>
  );
}

/**
 * One of the company's jobs as its members see it, read-only and with its status. Not the
 * candidate's view: there is no fit here. Editing, publishing and closing stay on the website.
 */
function JobContent() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const { companyId, jobId } = useLocalSearchParams<{ companyId: string; jobId: string }>();
  const job = useQuery({ queryKey: queryKeys.companyJob(companyId, jobId), queryFn: () => client.getCompanyJob(companyId, jobId), retry: false });
  if (!job.isSuccess) return <QueryState query={job} skeleton={[96, 160, 120]} />;

  const j = job.data;
  const date = (iso: string) => formatDate(locale, new Date(iso));
  const salary = jobSalary(t, locale, j);
  const level = (value: string) => t(`passport.levels.${value as "BEGINNER"}`);
  const dates = [
    { label: t("companyHub.jobCreated", { date: date(j.createdAt) }) },
    ...(j.publishedAt ? [{ label: t("jobs.list.published", { date: date(j.publishedAt) }) }] : []),
    ...(j.closedAt ? [{ label: t("jobs.list.closed", { date: date(j.closedAt) }) }] : []),
  ];
  return (
    <View style={styles.gap}>
      <View style={styles.small}>
        <AppText variant="h1" accessibilityRole="header">
          {j.title}
        </AppText>
        <View style={styles.wrap}>
          <Badge tone={JOB_STATUS_TONE[j.status]} label={t(`jobs.status.${j.status}`)} />
          <Chip icon="map-pin" label={jobLocation(t, j)} />
          <Chip icon="briefcase" label={t(`employmentType.${j.employmentType}`)} />
        </View>
      </View>
      {j.status === "PAUSED" && <Alert tone="info" message={t("jobs.notice.paused")} />}
      <AppText variant="bodySmall" tone="mutedForeground">
        {t("companyHub.jobWeb")}
      </AppText>

      <Card>
        <CardHeader title={t("companyHub.jobSkills")} />
        {j.skills.length === 0 ? (
          <AppText tone="mutedForeground">{t("companyHub.jobNoSkills")}</AppText>
        ) : (
          j.skills.map((skill, index) => (
            <View key={skill.skillId} style={styles.small}>
              {index > 0 && <Separator />}
              <View style={styles.between}>
                <AppText variant="label" style={styles.flex}>
                  {skill.name}
                </AppText>
                <Badge tone={skill.isRequired ? "info" : "neutral"} label={t(skill.isRequired ? "jobFeed.detail.required" : "jobFeed.detail.optional")} />
              </View>
              <AppText variant="bodySmall" tone="mutedForeground">
                {t("jobFeed.detail.minimum", { level: level(skill.minimumLevel) })}
              </AppText>
            </View>
          ))
        )}
      </Card>

      <Card>
        <CardHeader title={t("jobFeed.detail.about")} />
        <AppText>{j.description}</AppText>
      </Card>

      <Card>
        <CardHeader title={t("jobFeed.detail.details")} />
        <Row label={t("jobFeed.detail.salary")} value={salary ?? t("jobFeed.detail.salaryNone")} />
        {salary && (
          <AppText variant="caption" tone="mutedForeground">
            {t("jobFeed.detail.salaryNote")}
          </AppText>
        )}
        <Separator />
        <Row label={t("jobFeed.detail.postLanguage")} value={t(`language.${j.language}`)} />
        <Separator />
        <AppText variant="label">{t("companyHub.jobDates")}</AppText>
        {dates.map((d) => (
          <AppText key={d.label} variant="bodySmall" tone="mutedForeground">
            {d.label}
          </AppText>
        ))}
      </Card>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.between}>
      <AppText variant="bodySmall" tone="mutedForeground" style={styles.flex}>
        {label}
      </AppText>
      <AppText variant="label" style={styles.value}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  small: { gap: spacing[2] },
  flex: { flex: 1 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  value: { flexShrink: 1, textAlign: "right" },
});
