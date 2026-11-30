import { Feather } from "@expo/vector-icons";
import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { CandidateView, MyApplication } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { APPLICATION_STATUS_TONE, sharedProfileSections } from "../../lib/applications";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n, useTheme } from "../../theme/preferences-provider";
import { AppText, Badge, Card, Separator } from "../ui";

/** The signed-in candidate's applications, newest first. Shared by the Jobs tab, job detail and the application screen. */
export function useMyApplications(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: queryKeys.myApplications, queryFn: client.listMyApplications, enabled, retry: false });
}

export const openApplication = (applicationId: string) => router.push({ pathname: "/jobs/application", params: { applicationId } });

export function ApplicationStatusBadge({ status }: { status: MyApplication["status"] }) {
  const { t } = useI18n();
  return <Badge tone={APPLICATION_STATUS_TONE[status]} label={t(`applications.status.${status}`)} />;
}

/** One application in the Applied list. The whole card opens it. */
export function ApplicationCard({ application }: { application: MyApplication }) {
  const { t, locale } = useI18n();
  const status = t(`applications.status.${application.status}`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("applications.open", { title: application.job.title, company: application.job.company.name, status })}
      onPress={() => openApplication(application.id)}
    >
      {({ pressed }) => (
        <Card style={[styles.card, pressed && styles.pressed]}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <AppText variant="h4">{application.job.title}</AppText>
              <AppText tone="mutedForeground">{application.job.company.name}</AppText>
            </View>
            <ApplicationStatusBadge status={application.status} />
          </View>
          <AppText variant="caption" tone="mutedForeground">
            {t("applications.appliedOn", { date: formatDate(locale, new Date(application.createdAt)) })}
            {application.job.status !== "OPEN" ? ` · ${t("jobFeed.detail.notOpen")}` : ""}
          </AppText>
        </Card>
      )}
    </Pressable>
  );
}

/**
 * Exactly what a company will see of the candidate, every item, with parts the candidate's
 * settings keep from companies marked "Not shared".
 */
export function SharedProfile({ view }: { view: CandidateView }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const sections = sharedProfileSections(t, locale, view);
  return (
    <View>
      {sections.map((section, index) => {
        const hidden = section.items === null;
        return (
          <View key={section.key}>
            {index > 0 && <Separator />}
            <View style={[styles.section, hidden && styles.faded]}>
              <View style={styles.sectionHeader}>
                <Feather name={hidden ? "eye-off" : "eye"} size={16} color={hidden ? colors.mutedForeground : colors.success} />
                <AppText variant="label" style={styles.flex} accessibilityRole="header">
                  {section.title}
                </AppText>
                {hidden && <Badge label={t("applications.notShared")} />}
              </View>
              {section.items?.length === 0 && (
                <AppText variant="bodySmall" tone="mutedForeground">
                  {t("profile.notAdded")}
                </AppText>
              )}
              {section.items?.map((item, i) => (
                <AppText key={`${section.key}-${i}`} variant="bodySmall">
                  {item}
                </AppText>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing[3] },
  pressed: { opacity: 0.85 },
  flex: { flex: 1, gap: spacing[1] },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  section: { gap: spacing[1], paddingVertical: spacing[3] },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  faded: { opacity: 0.6 },
});
