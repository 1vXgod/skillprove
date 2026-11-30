import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { AppText, Avatar, Badge, Card, EmptyState, Separator } from "../../components/ui";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

export default function CompanyTeamScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <TeamContent />
      </SignedInGate>
    </Screen>
  );
}

/** Everyone in the company with their role, read-only. Roles change on the website. */
function TeamContent() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const { companyId } = useLocalSearchParams<{ companyId: string }>();
  const members = useQuery({ queryKey: queryKeys.companyMembers(companyId), queryFn: () => client.listMembers(companyId), retry: false });

  const header = (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("companyHub.team")}
      </AppText>
      <AppText tone="mutedForeground">{t("companyHub.teamDescription")}</AppText>
    </View>
  );
  if (!members.isSuccess) return <QueryState query={members} skeleton={[64, 64, 64]} header={header} />;
  return (
    <View style={styles.gap}>
      {header}
      {members.data.length === 0 ? (
        <EmptyState icon="users" title={t("companyHub.teamEmpty")} />
      ) : (
        <Card>
          {members.data.map((m, index) => {
            const name = m.email ?? t("companies.members.noEmail");
            return (
              <View key={m.id} style={styles.gap}>
                {index > 0 && <Separator />}
                <View style={styles.row}>
                  <Avatar name={name} size="sm" />
                  <View style={styles.flex}>
                    <AppText variant="label">{name}</AppText>
                    <AppText variant="caption" tone="mutedForeground">
                      {t("companies.members.joined", { date: formatDate(locale, new Date(m.createdAt)) })}
                    </AppText>
                    <View style={styles.wrap}>
                      <Badge tone="info" label={t(`companies.roles.${m.role}`)} />
                      {m.isYou && <Badge tone="success" label={t("companies.members.you")} />}
                      {m.status === "SUSPENDED" && <Badge tone="warning" label={t("companies.members.suspended")} />}
                    </View>
                  </View>
                </View>
              </View>
            );
          })}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[3] },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  flex: { flex: 1, gap: spacing[1] },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
});
