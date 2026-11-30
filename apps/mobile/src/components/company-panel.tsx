import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { MyCompany } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { errorMessage, queryKeys, useApiClient } from "../lib/use-api";
import { useI18n } from "../theme/preferences-provider";
import { Alert, AppText, Avatar, Badge, Button, Card, CardHeader, IconTile, Modal, Select, Separator, type Tone } from "./ui";

const VERIFICATION_TONE: Record<MyCompany["verificationStatus"], Tone> = { UNVERIFIED: "neutral", PENDING: "warning", VERIFIED: "success", REJECTED: "error" };

/** Refreshes everything that depends on which companies the user is in. */
function useRefreshMemberships() {
  const queryClient = useQueryClient();
  return () => Promise.all([queryKeys.me, queryKeys.myCompanies, queryKeys.myInvitations].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/**
 * The company the user is working in: initials (no logos yet), name, their role and the
 * verification status, anything passed as children (the follower count), a chooser when there are
 * several, and Leave company. Read-only otherwise:
 * the team is managed on the website. The API checks membership and role on every request.
 */
export function CompanyCard({ companies, current, onChoose, children }: { companies: MyCompany[]; current: MyCompany; onChoose: (companyId: string) => void; children?: ReactNode }) {
  const { t } = useI18n();
  const client = useApiClient();
  const refresh = useRefreshMemberships();
  const [confirming, setConfirming] = useState(false);
  const leave = useMutation({
    mutationFn: () => client.leaveCompany(current.companyId),
    onSuccess: async () => {
      setConfirming(false);
      await refresh();
    },
  });

  return (
    <Card>
      <View style={styles.identity}>
        <Avatar name={current.name} size="lg" />
        <View style={styles.flex}>
          <AppText variant="h3" accessibilityRole="header">
            {current.name}
          </AppText>
          <View style={styles.wrap}>
            <AppText variant="bodySmall" tone="mutedForeground">
              {t(`companies.roles.${current.role}`)}
            </AppText>
            <Badge tone={VERIFICATION_TONE[current.verificationStatus]} label={t(`companies.verificationStatus.${current.verificationStatus}`)} />
          </View>
        </View>
      </View>
      {children}
      {companies.length > 1 && (
        <Select label={t("companies.switchCompany")} value={current.companyId} onChange={onChoose} options={companies.map((c) => ({ value: c.companyId, label: c.name }))} />
      )}
      <Button
        label={t("companies.leave.action")}
        variant="outline"
        icon="log-out"
        onPress={() => {
          leave.reset();
          setConfirming(true);
        }}
      />
      <Modal
        visible={confirming}
        onClose={() => setConfirming(false)}
        dismissible={false}
        title={t("companies.leave.title", { name: current.name })}
        description={t("companies.leave.body")}
        footer={
          <View style={styles.gap}>
            {/* LAST_OWNER says to make someone else owner first (on the website). */}
            {leave.isError && <Alert tone="error" message={errorMessage(t, leave.error)} />}
            <Button label={t("companies.leave.action")} variant="destructive" loading={leave.isPending} onPress={() => leave.mutate()} fullWidth />
            <Button label={t("common.cancel")} variant="outline" disabled={leave.isPending} onPress={() => setConfirming(false)} fullWidth />
          </View>
        }
      />
    </Card>
  );
}

/**
 * Pending invitations to the user's verified email, accepted here without the link. Renders
 * nothing when there are none or they cannot be loaded.
 */
export function MyInvitationsCard() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const refresh = useRefreshMemberships();
  const list = useQuery({ queryKey: queryKeys.myInvitations, queryFn: client.listMyInvitations, retry: false });
  const accept = useMutation({ mutationFn: (invitationId: string) => client.acceptMyInvitation(invitationId), onSuccess: refresh });

  if (!list.data || list.data.length === 0) return null;
  return (
    <Card>
      <CardHeader title={t("companies.myInvitations.title")} description={t("companies.myInvitations.description")} />
      {accept.isError && <Alert tone="error" message={errorMessage(t, accept.error)} />}
      {list.data.map((invitation, index) => (
        <View key={invitation.id} style={styles.gap}>
          {index > 0 && <Separator />}
          <View style={styles.identity}>
            <IconTile icon="mail" size="sm" />
            <View style={styles.flex}>
              <AppText variant="label">{invitation.companyName}</AppText>
              <AppText variant="caption" tone="mutedForeground">
                {t(`companies.roles.${invitation.role}`)} · {t("companies.invitations.expires", { date: formatDate(locale, new Date(invitation.expiresAt)) })}
              </AppText>
            </View>
          </View>
          <Button
            label={t("companies.myInvitations.accept")}
            accessibilityLabel={`${t("companies.myInvitations.accept")}: ${invitation.companyName}`}
            loading={accept.isPending && accept.variables === invitation.id}
            disabled={accept.isPending}
            onPress={() => accept.mutate(invitation.id)}
          />
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  flex: { flex: 1, gap: spacing[1] },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing[2] },
  gap: { gap: spacing[3] },
});
