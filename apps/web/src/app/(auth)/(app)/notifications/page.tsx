import { createTranslator } from "@skillprove/shared/i18n";
import { NotificationList } from "../../../../components/notifications/notification-list";
import { PageHeader } from "../../../../components/shell/page-header";
import { getRequestPreferences } from "../../../../lib/preferences-server";

export default async function NotificationsPage() {
  const t = createTranslator((await getRequestPreferences()).locale);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("notificationCenter.title")} description={t("notificationCenter.description")} />
      <NotificationList />
    </div>
  );
}
