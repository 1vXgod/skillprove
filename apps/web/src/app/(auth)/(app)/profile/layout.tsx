import type { ReactNode } from "react";
import { ProfileTabs } from "../../../../components/profile/profile-tabs";

/** Profile, Privacy, and Account and settings share one sidebar entry and these tabs. */
export default function ProfileLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <ProfileTabs />
      {children}
    </div>
  );
}
