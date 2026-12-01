import { PASSPORT_LINK_LABEL_MAX, PASSPORT_LINK_MAX_ACTIVE } from "@skillprove/shared";
import { spacing } from "@skillprove/shared/design";
import { formatDate } from "@skillprove/shared/i18n";
import type { PassportLink } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Share, StyleSheet, View } from "react-native";
import { QrCode } from "../../components/qr-code";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { Alert, AppText, Badge, Button, Card, EmptyState, Input, Modal, RadioGroup, Separator } from "../../components/ui";
import { shareUrl, shareWebUrl } from "../../lib/share-links";
import { errorMessage, fieldErrorsOf, fieldMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

export default function ShareScreen() {
  return (
    <Screen showBack>
      <SignedInGate>
        <ShareContent />
      </SignedInGate>
    </Screen>
  );
}

type Expiry = "7" | "30" | "90" | "never";

/**
 * Share links on the phone (Milestone 11a, slice 6): the candidate's links with their status and
 * views, revoke, and a form for a new one. A new link and its QR code are shown once, right after
 * creating it; the token then lives only in this screen's memory and is dropped on Done.
 */
function ShareContent() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const links = useQuery({ queryKey: queryKeys.passportLinks, queryFn: client.listPassportLinks, retry: false });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<PassportLink | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.passportLinks });
  const revoke = useMutation({ mutationFn: (id: string) => client.revokePassportLink(id), onSuccess: () => void refresh(), onSettled: () => setRevoking(null) });

  const header = (
    <View style={styles.gapSmall}>
      <AppText variant="h1" accessibilityRole="header">
        {t("shareLinks.title")}
      </AppText>
      <AppText tone="mutedForeground">{t("shareLinks.intro")}</AppText>
    </View>
  );

  if (created) {
    return <CreatedLink url={created} onDone={() => setCreated(null)} />;
  }
  if (creating) {
    return (
      <CreateForm
        onCancel={() => setCreating(false)}
        onCreated={(url) => {
          setCreating(false);
          setCreated(url);
          void refresh();
        }}
      />
    );
  }
  if (!links.isSuccess) return <QueryState query={links} skeleton={[96, 96]} header={header} />;

  const activeCount = links.data.filter((l) => l.status === "active").length;
  const atLimit = activeCount >= PASSPORT_LINK_MAX_ACTIVE;
  return (
    <View style={styles.gap}>
      {header}
      {!shareWebUrl ? (
        <Alert tone="info" message={t("shareLinks.notSetUp")} />
      ) : (
        <>
          <Button label={t("shareLinks.newLink")} icon="plus" variant="glow" disabled={atLimit} onPress={() => setCreating(true)} fullWidth />
          {atLimit && <AppText variant="bodySmall" tone="mutedForeground">{t("shareLinks.limitReached")}</AppText>}
        </>
      )}
      {revoke.isError && <Alert tone="error" message={errorMessage(t, revoke.error)} />}
      {links.data.length === 0 ? (
        <EmptyState icon="link" title={t("shareLinks.empty")} description={t("shareLinks.emptyBody")} />
      ) : (
        <Card style={styles.list}>
          {links.data.map((link, index) => (
            <View key={link.id}>
              {index > 0 && <Separator />}
              <View style={styles.row}>
                <View style={styles.flex}>
                  <View style={styles.titleRow}>
                    <AppText variant="label" style={styles.flex}>
                      {link.label}
                    </AppText>
                    <Badge tone={link.status === "active" ? "success" : "neutral"} label={t(link.status === "active" ? "shareLinks.active" : "shareLinks.expired")} />
                  </View>
                  <AppText variant="caption" tone="mutedForeground">
                    {link.expiresAt ? t("shareLinks.expiresOn", { date: formatDate(locale, new Date(link.expiresAt)) }) : t("shareLinks.noExpiry")}
                  </AppText>
                  <AppText variant="caption" tone="mutedForeground">
                    {link.viewCount === 0 ? t("shareLinks.viewsNever") : `${t("shareLinks.views", { count: link.viewCount })}${link.lastViewedAt ? ` · ${t("shareLinks.lastViewed", { date: formatDate(locale, new Date(link.lastViewedAt)) })}` : ""}`}
                  </AppText>
                </View>
                <Button
                  label={t(link.status === "active" ? "shareLinks.revoke" : "shareLinks.remove")}
                  accessibilityLabel={`${t(link.status === "active" ? "shareLinks.revoke" : "shareLinks.remove")}: ${link.label}`}
                  variant="outline"
                  size="sm"
                  onPress={() => setRevoking(link)}
                />
              </View>
            </View>
          ))}
        </Card>
      )}
      <Modal
        visible={revoking !== null}
        onClose={() => !revoke.isPending && setRevoking(null)}
        dismissible={false}
        title={t("shareLinks.revokeTitle")}
        description={t("shareLinks.revokeBody")}
        footer={
          <View style={styles.gapSmall}>
            <Button label={t("shareLinks.revoke")} variant="destructive" loading={revoke.isPending} onPress={() => revoking && revoke.mutate(revoking.id)} fullWidth />
            <Button label={t("common.cancel")} variant="outline" disabled={revoke.isPending} onPress={() => setRevoking(null)} fullWidth />
          </View>
        }
      />
    </View>
  );
}

function CreateForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (url: string) => void }) {
  const { t } = useI18n();
  const client = useApiClient();
  const [label, setLabel] = useState("");
  const [expiry, setExpiry] = useState<Expiry>("30");
  const create = useMutation({
    mutationFn: () => client.createPassportLink({ label, expiresInDays: expiry === "never" ? null : (Number(expiry) as 7 | 30 | 90) }),
    // The token is turned into the link here and never stored or logged.
    onSuccess: (result) => shareWebUrl && onCreated(shareUrl(shareWebUrl, result.token)),
  });
  const fields = create.isError ? fieldErrorsOf(create.error) : {};
  const formError = create.isError && Object.keys(fields).length === 0 ? errorMessage(t, create.error) : undefined;
  return (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("shareLinks.createTitle")}
      </AppText>
      <Input label={t("shareLinks.label")} helperText={t("shareLinks.labelHint")} value={label} onChangeText={setLabel} maxLength={PASSPORT_LINK_LABEL_MAX} error={fieldMessage(t, fields.label)} autoFocus />
      <RadioGroup
        label={t("shareLinks.expiry")}
        value={expiry}
        onChange={setExpiry}
        options={[
          { value: "7", label: t("shareLinks.expiry7") },
          { value: "30", label: t("shareLinks.expiry30") },
          { value: "90", label: t("shareLinks.expiry90") },
          { value: "never", label: t("shareLinks.expiryNever") },
        ]}
      />
      {formError && <Alert tone="error" message={formError} />}
      <Button label={t("shareLinks.create")} variant="glow" loading={create.isPending} disabled={label.trim() === ""} onPress={() => create.mutate()} fullWidth />
      <Button label={t("common.cancel")} variant="outline" disabled={create.isPending} onPress={onCancel} fullWidth />
    </View>
  );
}

/** Shown once. The link is in memory only; Done drops it for good. */
function CreatedLink({ url, onDone }: { url: string; onDone: () => void }) {
  const { t } = useI18n();
  return (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("shareLinks.createdTitle")}
      </AppText>
      <Alert tone="warning" message={t("shareLinks.createdWarning")} />
      <Card style={styles.qrCard}>
        <QrCode value={url} size={240} />
        <AppText variant="caption" tone="mutedForeground">
          {t("shareLinks.qrHint")}
        </AppText>
        <AppText variant="bodySmall" selectable style={styles.url}>
          {url}
        </AppText>
      </Card>
      <Button label={t("shareLinks.share")} icon="share" variant="glow" onPress={() => void Share.share({ message: url })} fullWidth />
      <Button label={t("shareLinks.done")} variant="outline" onPress={onDone} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: spacing[4] },
  gapSmall: { gap: spacing[2] },
  flex: { flex: 1, gap: spacing[1] },
  list: { padding: 0, gap: 0, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  qrCard: { alignItems: "center", gap: spacing[3] },
  url: { textAlign: "center" },
});
