"use client";

import { formatDate } from "@skillprove/shared/i18n";
import type { CompanyAssessmentInvitation } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { BookmarkIcon, SendIcon } from "../icons";
import { Alert, Button, Card, CardContent, EmptyState } from "../ui";
import { CandidateCard } from "./discover";
import { InvitedNotice, InviteDialog } from "./invite-dialog";
import { CandidateTabs, DiscoverLink, JobSelect, ReadError, ScreenSkeleton, useRecruiting, useSaveCandidate } from "./shared";

/**
 * The company's saved candidates (Milestone 12, slice 5), newest first, with live fit for a chosen
 * job. Private: candidates are never told. The API leaves out anyone the company can no longer see.
 */
export function SavedCandidates() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const { companyId, blocked } = useRecruiting();
  const [jobId, setJobId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: queryKeys.savedCandidates(companyId, jobId, locale),
    queryFn: () => client.listSavedCandidates(companyId, jobId ?? undefined),
    enabled: blocked === null,
    retry: false,
  });
  const save = useSaveCandidate(companyId);
  const [inviting, setInviting] = useState<{ profileId: string; fullName: string } | null>(null);
  const [invited, setInvited] = useState<{ invitation: CompanyAssessmentInvitation; name: string } | null>(null);

  if (blocked) {
    return (
      <div className="flex flex-col gap-5">
        <CandidateTabs current="saved" />
        {blocked}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <CandidateTabs current="saved" />
      <p className="type-body-small text-muted-foreground">{t("discovery.savePrivate")}</p>
      <JobSelect companyId={companyId} value={jobId} onChange={setJobId} noneLabel={t("discovery.noJobSaved")} />
      {invited && <InvitedNotice invitation={invited.invitation} name={invited.name} />}
      {save.isError && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}
      {list.isPending ? (
        <ScreenSkeleton label={t("discovery.loading")} />
      ) : list.isError ? (
        <ReadError error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState icon={<BookmarkIcon size={20} />} title={t("discovery.savedEmpty")} description={t("discovery.savedEmptyBody")} action={<DiscoverLink />} />
          </CardContent>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((candidate) => (
            <li key={candidate.id}>
              <CandidateCard
                candidate={candidate}
                jobId={jobId}
                savePending={save.isPending && save.variables?.profileId === candidate.id}
                onToggleSave={() => save.mutate({ profileId: candidate.id, save: !candidate.saved })}
                footer={
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <span className="type-caption text-muted-foreground">{t("discovery.savedOn", { date: formatDate(locale, new Date(candidate.savedAt)) })}</span>
                    <Button size="sm" variant="outline" icon={<SendIcon size={16} />} onClick={() => setInviting({ profileId: candidate.id, fullName: candidate.fullName })}>
                      {t("invite.open")}
                    </Button>
                  </div>
                }
              />
            </li>
          ))}
        </ul>
      )}
      {inviting && (
        <InviteDialog
          open
          onOpenChange={(open) => !open && setInviting(null)}
          companyId={companyId}
          candidate={inviting}
          onInvited={(invitation) => {
            setInvited({ invitation, name: inviting.fullName });
            setInviting(null);
          }}
        />
      )}
    </div>
  );
}
