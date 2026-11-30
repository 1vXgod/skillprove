import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { Invitation } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { AppText, Badge, Card, EmptyState, IconTile, Separator, type Tone } from "../../components/ui";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

const STATUS_TONE: Record<Invitation["status"], Tone> = { PENDING: "warning", ACCEPTED: "success", REVOKED: "neutral", EXPIRED: "neutral" };

export default function CompanyInvitationsScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <InvitationsContent />
      </SignedInGate>
    </Screen>
  );
}

/**
 * The company's pending invitations, for owners and admins (the hub shows the row only to them,
 * and the API refuses anyone else). Sending and revoking happen on the website.
 */
function InvitationsContent() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const { companyId } = useLocalSearchParams<{ companyId: string }>();
  const list = useQuery({ queryKey: queryKeys.companyInvitations(companyId), queryFn: () => client.listInvitations(companyId), retry: false });

  const header = (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("companyHub.invitations")}
      </AppText>
      <AppText tone="mutedForeground">{t("companyHub.invitationsDescription")}</AppText>
    </View>
  );
  if (!list.isSuccess) return <QueryState query={list} skeleton={[64, 64]} header={header} />;
  const pending = list.data.filter((i) => i.status === "PENDING");
  return (
    <View style={styles.gap}>
      {header}
      {pending.length === 0 ? (
        <EmptyState icon="mail" title={t("companies.invitations.empty")} />
      ) : (
        <Card>
          {pending.map((invitation, index) => (
            <View key={invitation.id} style={styles.gap}>
              {index > 0 && <Separator />}
              <View style={styles.row}>
                <IconTile icon="mail" size="sm" />
                <View style={styles.flex}>
                  <AppText variant="label">{invitation.email}</AppText>
                  <AppText variant="caption" tone="mutedForeground">
                    {t(`companies.roles.${invitation.role}`)} · {t("companies.invitations.expires", { date: formatDate(locale, new Date(invitation.expiresAt)) })}
                  </AppText>
                </View>
                <Badge tone={STATUS_TONE[invitation.status]} label={t(`companyHub.invitationStatus.${invitation.status}`)} />
              </View>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[3] },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  flex: { flex: 1, gap: spacing[1] },
});
