import { AcceptInvitation } from "../../../../../components/company/accept-invitation";

/** The link an inviter copies. Signing in first is required by the proxy. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AcceptInvitation token={decodeURIComponent(token)} />;
}
