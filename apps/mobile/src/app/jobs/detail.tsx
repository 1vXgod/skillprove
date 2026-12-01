import { ApiClientError } from "@skillprove/api-client";
import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { JobDetail } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { openApplication, useMyApplications } from "../../components/jobs/applications";
import { FitBadge } from "../../components/jobs/job-card";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Badge, Button, Card, CardHeader, Chip, EmptyState, Progress, Separator } from "../../components/ui";
import { jobLocation, jobSalary, matchLevel, percent } from "../../lib/jobs";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

export default function JobDetailScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  return (
    <Screen showBack footer={<ActionBar jobId={jobId} />}>
      <SignedInGate>
        <DetailContent jobId={jobId} />
      </SignedInGate>
    </Screen>
  );
}

function useJobDetail(jobId: string) {
  const { locale } = useI18n();
  const client = useApiClient();
  return useQuery({ queryKey: queryKeys.jobDetail(jobId, locale), queryFn: () => client.getJobDetail(jobId), retry: false });
}

/** Updates the cached detail in place after save or follow, and refreshes the saved list. */
function usePatchDetail(jobId: string) {
  const { locale } = useI18n();
  const queryClient = useQueryClient();
  return (patch: (job: JobDetail) => JobDetail) => queryClient.setQueryData<JobDetail>(queryKeys.jobDetail(jobId, locale), (job) => (job ? patch(job) : job));
}

const isNotFound = (error: unknown) => error instanceof ApiClientError && error.status === 404;

/**
 * Apply (or, once applied, the application's status, which opens it) and Save. One application per
 * job: after withdrawing or being declined, the status stays here instead of Apply.
 */
function ActionBar({ jobId }: { jobId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const detail = useJobDetail(jobId);
  const applications = useMyApplications();
  const patch = usePatchDetail(jobId);
  const toggle = useMutation({
    mutationFn: (save: boolean) => (save ? client.saveJob(jobId) : client.unsaveJob(jobId)),
    onSuccess: (_data, save) => {
      patch((job) => ({ ...job, isSaved: save }));
      void queryClient.invalidateQueries({ queryKey: queryKeys.savedJobs(locale) });
    },
  });
  if (!detail.isSuccess) return null;
  const saved = detail.data.isSaved;
  const application = applications.data?.find((a) => a.job.id === jobId) ?? null;
  return (
    <View style={styles.gapSmall}>
      {toggle.isError && <Alert tone="error" message={errorMessage(t, toggle.error)} />}
      {application ? (
        <Button
          label={t("applications.applied", { status: t(`applications.status.${application.status}`) })}
          accessibilityHint={t("applications.viewApplication")}
          icon="check"
          variant="secondary"
          onPress={() => openApplication(application.id)}
          fullWidth
        />
      ) : (
        <Button
          label={t("applications.apply")}
          icon="send"
          variant="glow"
          // Until the user's applications load, Apply waits, so it never shows for a job already applied to.
          disabled={!applications.isSuccess}
          onPress={() => router.push({ pathname: "/jobs/apply", params: { jobId } })}
          fullWidth
        />
      )}
      <Button
        label={t(saved ? "jobFeed.detail.unsave" : "jobFeed.detail.save")}
        icon="bookmark"
        variant="outline"
        loading={toggle.isPending}
        onPress={() => toggle.mutate(!saved)}
        fullWidth
      />
    </View>
  );
}

function DetailContent({ jobId }: { jobId: string }) {
  const { t, locale } = useI18n();
  const detail = useJobDetail(jobId);

  if (detail.isError && isNotFound(detail.error)) {
    return (
      <EmptyState
        icon="slash"
        title={t("jobFeed.detail.notOpen")}
        description={t("jobFeed.detail.notOpenDescription")}
        action={<Button label={t("jobFeed.detail.backToJobs")} variant="outline" size="sm" onPress={() => router.replace("/jobs")} />}
      />
    );
  }
  if (!detail.isSuccess) return <QueryState query={detail} skeleton={[96, 200, 160]} />;

  const job = detail.data;
  const salary = jobSalary(t, locale, job);
  return (
    <View style={styles.gap}>
      <View style={styles.gapSmall}>
        <AppText variant="h1" accessibilityRole="header">
          {job.title}
        </AppText>
        <View style={styles.wrap}>
          <Chip icon="map-pin" label={jobLocation(t, job)} />
          <Chip icon="briefcase" label={t(`employmentType.${job.employmentType}`)} />
          {job.isSaved && <Badge tone="info" label={t("jobFeed.detail.savedBadge")} />}
        </View>
      </View>

      <CompanyRow job={job} />
      <FitSection job={job} />
      <WhySection job={job} />
      <RaiseSection job={job} />

      <Card style={styles.gapSmall}>
        <CardHeader title={t("jobFeed.detail.about")} />
        <AppText>{job.description}</AppText>
      </Card>

      <Card style={styles.gapSmall}>
        <CardHeader title={t("jobFeed.detail.details")} />
        <Detail label={t("jobFeed.detail.salary")} value={salary ?? t("jobFeed.detail.salaryNone")} />
        {salary && (
          <AppText variant="caption" tone="mutedForeground">
            {t("jobFeed.detail.salaryNote")}
          </AppText>
        )}
        <Separator />
        <Detail label={t("jobFeed.detail.postLanguage")} value={t(`language.${job.language}`)} />
        <Separator />
        <Detail label={t("jobFeed.detail.published")} value={formatDate(locale, new Date(job.publishedAt))} />
      </Card>
    </View>
  );
}

function CompanyRow({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  const client = useApiClient();
  const patch = usePatchDetail(job.id);
  const following = job.company.isFollowing;
  const toggle = useMutation({
    mutationFn: (follow: boolean) => (follow ? client.followCompany(job.company.id) : client.unfollowCompany(job.company.id)),
    onSuccess: (_data, follow) => patch((current) => ({ ...current, company: { ...current.company, isFollowing: follow } })),
  });
  return (
    <Card style={styles.gapSmall}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="h4">{job.company.name}</AppText>
          {following && (
            <AppText variant="caption" tone="success">
              {t("jobFeed.detail.following")}
            </AppText>
          )}
        </View>
        <Button
          label={t(following ? "jobFeed.detail.unfollow" : "jobFeed.detail.follow")}
          accessibilityLabel={t(following ? "jobFeed.detail.unfollowCompany" : "jobFeed.detail.followCompany", { company: job.company.name })}
          size="sm"
          variant={following ? "ghost" : "outline"}
          loading={toggle.isPending}
          onPress={() => toggle.mutate(!following)}
        />
      </View>
      <AppText variant="caption" tone="mutedForeground">
        {t("jobFeed.detail.followNote")}
      </AppText>
      {toggle.isError && <Alert tone="error" message={errorMessage(t, toggle.error)} />}
    </Card>
  );
}

function FitSection({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  const { fit } = job;
  const parts = (["required", "optional", "logistics"] as const).map((key) => ({ key, value: fit.parts[key], weight: fit.weights[key] }));
  return (
    <Card style={styles.gap}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="h3">{t("jobFeed.detail.yourFit")}</AppText>
          <AppText variant="bodySmall" tone="mutedForeground">
            {t("jobFeed.liveNote")}
          </AppText>
        </View>
        <FitBadge fit={fit.fit} size="lg" />
      </View>
      {parts.map((part) => {
        const name = t(`jobFeed.detail.parts.${part.key}`);
        return (
          <View key={part.key} style={styles.gapSmall}>
            <View style={styles.between}>
              <AppText variant="label" style={styles.flex}>
                {name}
              </AppText>
              <AppText variant="bodySmall" tone="mutedForeground">
                {part.value === null ? t("jobFeed.detail.partNone") : `${percent(part.value)}%`}
              </AppText>
            </View>
            {part.value !== null && <Progress value={percent(part.value)} label={t("jobFeed.detail.partValue", { name, percent: percent(part.value) })} />}
            {part.weight > 0 && (
              <AppText variant="caption" tone="mutedForeground">
                {t("jobFeed.detail.weight", { weight: part.weight })}
              </AppText>
            )}
          </View>
        );
      })}
    </Card>
  );
}

function WhySection({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  const level = (value: string) => t(`passport.levels.${value as "BEGINNER"}`);
  const logistics = (["workMode", "employmentType", "location"] as const).map((key) => ({ key, match: matchLevel(job.fit.logistics[key]) }));
  return (
    <Card style={styles.gap}>
      <CardHeader title={t("jobFeed.detail.why")} />
      {job.fit.skills.map((skill) => (
        <View key={skill.skillId} style={styles.gapSmall}>
          <View style={styles.between}>
            <AppText variant="label" style={styles.flex}>
              {skill.name}
            </AppText>
            <Badge tone={skill.isRequired ? "info" : "neutral"} label={t(skill.isRequired ? "jobFeed.detail.required" : "jobFeed.detail.optional")} />
          </View>
          <AppText variant="bodySmall" tone="mutedForeground">
            {t("jobFeed.detail.minimum", { level: level(skill.minimumLevel) })} ·{" "}
            {skill.candidateLevel ? t(`jobFeed.detail.evidence.${skill.evidence}`, { level: level(skill.candidateLevel) }) : t("jobFeed.detail.evidence.none")}
          </AppText>
          <Progress value={percent(skill.credit)} label={t("jobFeed.detail.credit", { name: skill.name, percent: percent(skill.credit) })} />
        </View>
      ))}
      <Separator />
      {logistics.map((row) => (
        <View key={row.key} style={styles.between}>
          <AppText variant="label" style={styles.flex}>
            {t(`jobFeed.detail.logistics.${row.key}`)}
          </AppText>
          <AppText variant="bodySmall" tone={row.match === "full" ? "success" : "mutedForeground"}>
            {t(`jobFeed.detail.match.${row.match}`)}
          </AppText>
        </View>
      ))}
    </Card>
  );
}

function RaiseSection({ job }: { job: JobDetail }) {
  const { t } = useI18n();
  return (
    <Card style={styles.gap}>
      <CardHeader title={t("jobFeed.detail.raise")} description={job.fit.raise.length > 0 ? t("jobFeed.detail.raiseDescription") : undefined} />
      {job.fit.raise.length === 0 ? (
        <AppText tone="mutedForeground">{t("jobFeed.detail.raiseEmpty")}</AppText>
      ) : (
        job.fit.raise.map((item, index) => (
          <View key={item.skillId} style={styles.gapSmall}>
            {index > 0 && <Separator />}
            <View style={styles.between}>
              <AppText variant="label" style={styles.flex}>
                {item.name}
              </AppText>
              <AppText variant="label" tone="success">
                {t("jobFeed.detail.gain", { points: item.gain })}
              </AppText>
            </View>
            {item.assessment ? (
              <>
                <AppText variant="bodySmall" tone="mutedForeground">
                  {item.assessment.title}
                </AppText>
                <Button
                  label={t("jobFeed.detail.takeAssessment")}
                  accessibilityLabel={t("jobFeed.detail.takeAssessmentFor", { title: item.assessment.title })}
                  icon="edit-3"
                  size="sm"
                  variant="outline"
                  onPress={() => router.push({ pathname: "/skills", params: { view: "take", assessmentId: item.assessment?.assessmentId ?? "" } })}
                />
              </>
            ) : (
              <AppText variant="bodySmall" tone="mutedForeground">
                {t("jobFeed.detail.noAssessment")}
              </AppText>
            )}
          </View>
        ))
      )}
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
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
  gapSmall: { gap: spacing[2] },
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing[3] },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  value: { flexShrink: 1, textAlign: "right" },
});
