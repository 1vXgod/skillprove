import { Feather } from "@expo/vector-icons";
import { controlHeights, radius, spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { MyCompany } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { CompanyCard, MyInvitationsCard } from "../../components/company-panel";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Card, CardHeader, EmptyState, IconTile, Separator, Skeleton, type IconName } from "../../components/ui";
import { companySections, type CompanySection } from "../../lib/company";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n, useTheme } from "../../theme/preferences-provider";

export default function CompanyScreen() {
  return (
    <Screen tab>
      <SignedInGate>
        <CompanyHub />
      </SignedInGate>
    </Screen>
  );
}

/**
 * The Company tab: invitations for you, the company with your role, its verification and
 * followers, Leave company, and a row for each section (jobs, assessments, team, and invitations for
 * owners and admins), each opening a read-only screen. Editing stays on the website.
 */
function CompanyHub() {
  const { t } = useI18n();
  const client = useApiClient();
  const me = useQuery({ queryKey: queryKeys.myCompanies, queryFn: client.listMyCompanies, retry: false });
  const [chosen, setChosen] = useState<string | null>(null);
  const companies = me.data ?? [];
  const current = companies.find((c) => c.companyId === chosen) ?? companies[0] ?? null;

  const header = (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("companyHub.title")}
      </AppText>
      <Alert tone="info" message={t("companyHub.readOnly")} />
    </View>
  );

  if (!me.isSuccess) return <QueryState query={me} skeleton={[120, 96, 64]} header={header} />;
  if (!current) {
    return (
      <View style={styles.gap}>
        {header}
        <MyInvitationsCard />
        <EmptyState icon="briefcase" title={t("companies.noCompany")} />
      </View>
    );
  }
  return (
    <View style={styles.gap}>
      {header}
      <MyInvitationsCard />
      <CompanyCard companies={companies} current={current} onChoose={setChosen}>
        <Followers companyId={current.companyId} />
      </CompanyCard>
      <VerificationCard company={current} />
      <Sections company={current} />
    </View>
  );
}

function Followers({ companyId }: { companyId: string }) {
  const { t } = useI18n();
  const client = useApiClient();
  const followers = useQuery({ queryKey: queryKeys.companyFollowers(companyId), queryFn: () => client.getFollowerCount(companyId), retry: false });
  if (!followers.isSuccess) return null;
  return (
    <View>
      <AppText variant="label">{t("companyHub.followers", { count: followers.data })}</AppText>
      <AppText variant="caption" tone="mutedForeground">
        {t("companyHub.followersNote")}
      </AppText>
    </View>
  );
}

/** Where verification stands, worded per status, with the team's note after a rejection. */
function VerificationCard({ company }: { company: MyCompany }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const verification = useQuery({ queryKey: queryKeys.companyVerification(company.companyId), queryFn: () => client.getVerification(company.companyId), retry: false });
  const date = (iso: string) => formatDate(locale, new Date(iso));
  if (!verification.isSuccess) return <QueryState query={verification} skeleton={[96]} />;
  const v = verification.data;
  const body =
    v.status === "VERIFIED" && v.verifiedAt
      ? t("companies.verification.verifiedBody", { date: date(v.verifiedAt) })
      : v.status === "PENDING"
        ? t("companies.verification.pendingBody")
        : v.status === "REJECTED"
          ? t("companies.verification.rejectedBody")
          : t("companies.verification.unverifiedBody");
  return (
    <Card>
      <CardHeader title={t("companies.verification.title")} description={t(`companies.verificationStatus.${v.status}`)} />
      <AppText>{body}</AppText>
      {v.status === "PENDING" && v.latest && (
        <AppText variant="bodySmall" tone="mutedForeground">
          {t("companies.verification.sentOn", { date: date(v.latest.createdAt) })}
        </AppText>
      )}
      {v.status === "REJECTED" && v.latest?.reviewNote && <Alert tone="warning" title={t("companies.verification.note")} message={v.latest.reviewNote} />}
      {v.status !== "VERIFIED" && (
        <AppText variant="bodySmall" tone="mutedForeground">
          {t("companyHub.verificationWeb")}
        </AppText>
      )}
    </Card>
  );
}

const SECTION_ICON: Record<CompanySection, IconName> = { jobs: "briefcase", assessments: "clipboard", team: "users", invitations: "mail" };

/** One row per section the role can open, with a count. */
function Sections({ company }: { company: MyCompany }) {
  const { t } = useI18n();
  const client = useApiClient();
  const id = company.companyId;
  const sections = companySections(company.role);
  const canSeeInvitations = sections.includes("invitations");
  const jobs = useQuery({ queryKey: queryKeys.companyJobs(id), queryFn: () => client.listCompanyJobs(id), retry: false });
  const assessments = useQuery({ queryKey: [...queryKeys.assessments(id), "count"], queryFn: () => client.listAssessments(id, { pageSize: 1 }), retry: false });
  const members = useQuery({ queryKey: queryKeys.companyMembers(id), queryFn: () => client.listMembers(id), retry: false });
  const invitations = useQuery({ queryKey: queryKeys.companyInvitations(id), queryFn: () => client.listInvitations(id), enabled: canSeeInvitations, retry: false });
  // undefined while loading (a placeholder shows), null when it could not be loaded (nothing shows).
  const settle = <T,>(query: { data?: T; isPending: boolean; fetchStatus: string }, text: (data: T) => string) =>
    query.data !== undefined ? text(query.data) : query.isPending && query.fetchStatus === "fetching" ? undefined : null;
  const count: Record<CompanySection, string | null | undefined> = {
    jobs: settle(jobs, (d) => t("companyHub.jobsCount", { open: d.filter((j) => j.status === "OPEN").length, total: d.length })),
    assessments: settle(assessments, (d) => t("companyHub.assessmentsCount", { count: d.total })),
    team: settle(members, (d) => t("companyHub.teamCount", { count: d.length })),
    invitations: settle(invitations, (d) => t("companyHub.invitationsCount", { count: d.filter((i) => i.status === "PENDING").length })),
  };
  return (
    <Card accessibilityLabel={t("companyHub.sections")}>
      {sections.map((section, index) => (
        <View key={section}>
          {index > 0 && <Separator />}
          <SectionRow section={section} detail={count[section]} onPress={() => router.push({ pathname: `/company/${section}`, params: { companyId: id } })} />
        </View>
      ))}
    </Card>
  );
}

function SectionRow({ section, detail, onPress }: { section: CompanySection; detail: string | null | undefined; onPress: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const title = t(`companyHub.${section}`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${t("companyHub.open", { section: title })}, ${detail}` : t("companyHub.open", { section: title })}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <IconTile icon={SECTION_ICON[section]} size="sm" />
      <View style={styles.flex}>
        <AppText variant="label">{title}</AppText>
        {detail ? (
          <AppText variant="caption" tone="mutedForeground">
            {detail}
          </AppText>
        ) : detail === undefined ? (
          <Skeleton width={80} height={12} />
        ) : null}
      </View>
      <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  flex: { flex: 1, gap: spacing[1] },
  row: { minHeight: controlHeights.touch, flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2], borderRadius: radius.md },
  pressed: { opacity: 0.85 },
});
