import { spacing } from "@skillprove/shared/design";
import { StyleSheet, View } from "react-native";
import { InvitationCard, useMyAssessmentInvitations } from "../../components/invitations";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { AppText, EmptyState } from "../../components/ui";
import { sortInvitations } from "../../lib/invitations";
import { useI18n } from "../../theme/preferences-provider";

export default function InvitationsScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <InvitationsContent />
      </SignedInGate>
    </Screen>
  );
}

/** The candidate's assessment invitations (Milestone 12, slice 6): the ones still waiting first. */
function InvitationsContent() {
  const { t } = useI18n();
  const list = useMyAssessmentInvitations();
  const header = (
    <View style={styles.gapSmall}>
      <AppText variant="h1" accessibilityRole="header">
        {t("myInvitations.title")}
      </AppText>
      <AppText tone="mutedForeground">{t("myInvitations.description")}</AppText>
    </View>
  );
  if (!list.isSuccess) return <QueryState query={list} skeleton={[72, 72]} header={header} />;
  return (
    <View style={styles.gap}>
      {header}
      {list.data.length === 0 ? (
        <EmptyState icon="clipboard" title={t("myInvitations.empty")} description={t("myInvitations.emptyBody")} />
      ) : (
        sortInvitations(list.data).map((invitation) => <InvitationCard key={invitation.id} invitation={invitation} />)
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  gapSmall: { gap: spacing[2] },
});
