import { radius, spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { JobFeedItem } from "@skillprove/validation";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { jobLocation } from "../../lib/jobs";
import { useI18n, useTheme } from "../../theme/preferences-provider";
import { AppText, Card, Chip, Progress } from "../ui";

export const openJob = (jobId: string) => router.push({ pathname: "/jobs/detail", params: { jobId } });

/** The fit number with its bar. It is fit-v1, live, 0 to 100; the detail screen explains it. */
export function FitBadge({ fit, size = "md" }: { fit: number; size?: "md" | "lg" }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={t("jobFeed.fitAria", { fit })}
      style={[styles.fit, size === "lg" && styles.fitLarge, { backgroundColor: colors.secondary, borderColor: colors.border }]}
    >
      <AppText variant={size === "lg" ? "h1" : "h3"} tone="primary">
        {fit}
      </AppText>
      <AppText variant="caption" tone="mutedForeground">
        {t("jobFeed.fitLabel")}
      </AppText>
    </View>
  );
}

/** A job in the feed or the saved list. The whole card opens the job. */
export function JobCard({ job }: { job: JobFeedItem }) {
  const { t, locale } = useI18n();
  const required = job.skills.filter((s) => s.isRequired);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("jobFeed.open", { title: job.title })} onPress={() => openJob(job.id)}>
      {({ pressed }) => (
        <Card style={[styles.card, pressed && styles.pressed]}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <AppText variant="h4">{job.title}</AppText>
              <AppText tone="mutedForeground">{job.company.name}</AppText>
            </View>
            <FitBadge fit={job.fit} />
          </View>
          <View style={styles.wrap}>
            <Chip icon="map-pin" label={jobLocation(t, job)} />
            <Chip icon="briefcase" label={t(`employmentType.${job.employmentType}`)} />
          </View>
          {required.length > 0 && (
            <AppText variant="bodySmall" tone="mutedForeground" numberOfLines={2}>
              {required.map((s) => s.name).join(" · ")}
            </AppText>
          )}
          <Progress value={job.fit} label={t("jobFeed.fitAria", { fit: job.fit })} />
          <AppText variant="caption" tone="mutedForeground">
            {t("jobFeed.published", { date: formatDate(locale, new Date(job.publishedAt)) })}
          </AppText>
        </Card>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing[3] },
  pressed: { opacity: 0.85 },
  flex: { flex: 1, gap: spacing[1] },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  fit: { minWidth: 56, alignItems: "center", paddingHorizontal: spacing[2], paddingVertical: spacing[1], borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  fitLarge: { minWidth: 88, paddingVertical: spacing[2] },
});
