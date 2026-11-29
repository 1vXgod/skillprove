"use client";

import { COMPANY_ROLES, type CompanyRole } from "@skillprove/permissions";
import { formatDate } from "@skillprove/shared/i18n";
import type { CompanyMember, MemberUpdateInput } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { MoreIcon, TrashIcon, UserIcon } from "../icons";
import { Alert, AlertDialog, Avatar, Badge, Card, CardContent, CardHeader, DropdownMenu, IconButton, Select, Skeleton } from "../ui";

/**
 * The team. Owners and admins change roles, suspend and remove; only owners touch owners, and
 * nobody changes their own row. These rules only hide controls: the API enforces them, and the
 * last active owner is protected by the API and a database trigger.
 */
export function CompanyMembers() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { companyId, canManage, isOwner } = useCompany();
  const id = companyId ?? "";
  const members = useQuery({ queryKey: queryKeys.members(id), queryFn: () => client.listMembers(id), enabled: companyId !== null, retry: false });
  const [removing, setRemoving] = useState<CompanyMember | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.members(id) });
  const update = useMutation({ mutationFn: ({ memberId, change }: { memberId: string; change: MemberUpdateInput }) => client.updateMember(id, memberId, change), onSettled: refresh });
  const remove = useMutation({ mutationFn: (memberId: string) => client.removeMember(id, memberId), onSettled: refresh });
  const failure = update.error ?? remove.error;

  if (members.isPending) return <Skeleton className="h-64 w-full" />;
  if (members.isError) return <LoadError message={errorMessage(t, members.error)} onRetry={() => void members.refetch()} />;

  const nameOf = (m: CompanyMember) => m.email ?? t("companies.members.noEmail");
  const canChange = (m: CompanyMember) => canManage && !m.isYou && (isOwner || m.role !== "OWNER");
  const roleOptions = COMPANY_ROLES.filter((role) => isOwner || role !== "OWNER").map((role) => ({ value: role, label: t(`companies.roles.${role}`) }));

  return (
    <Card>
      <CardHeader title={t("companies.members.title")} description={t("companies.members.description")} />
      <CardContent className="flex flex-col gap-3">
        {failure && <Alert tone="error">{errorMessage(t, failure)}</Alert>}
        <ul className="flex flex-col divide-y divide-border" data-testid="member-list">
          {members.data.map((m) => (
            <li key={m.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {m.email ? <Avatar name={m.email} size="sm" /> : <span className="inline-flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground"><UserIcon size={16} /></span>}
                <div className="flex min-w-0 flex-col">
                  <span className="type-label break-all text-foreground">{nameOf(m)}</span>
                  <span className="flex flex-wrap items-center gap-2 type-caption text-muted-foreground">
                    {t("companies.members.joined", { date: formatDate(locale, new Date(m.createdAt)) })}
                    {m.isYou && <Badge tone="info">{t("companies.members.you")}</Badge>}
                    {m.status === "SUSPENDED" && <Badge tone="warning">{t("companies.members.suspended")}</Badge>}
                  </span>
                </div>
              </div>
              {canChange(m) ? (
                <div className="flex items-end gap-2">
                  <div className="w-44">
                    <Select
                      label={t("companies.members.roleFor", { name: nameOf(m) })}
                      className="[&>label]:sr-only"
                      value={m.role}
                      disabled={update.isPending}
                      onChange={(e) => update.mutate({ memberId: m.id, change: { role: e.target.value as CompanyRole } })}
                      options={roleOptions}
                    />
                  </div>
                  <DropdownMenu
                    trigger={(props) => <IconButton {...props} label={t("companies.members.actionsFor", { name: nameOf(m) })} icon={<MoreIcon size={18} />} />}
                    groups={[
                      {
                        items: [
                          m.status === "ACTIVE"
                            ? { key: "suspend", label: t("companies.members.suspend"), onSelect: () => update.mutate({ memberId: m.id, change: { status: "SUSPENDED" } }) }
                            : { key: "reactivate", label: t("companies.members.reactivate"), onSelect: () => update.mutate({ memberId: m.id, change: { status: "ACTIVE" } }) },
                          { key: "remove", label: t("companies.members.remove"), icon: <TrashIcon size={16} />, destructive: true, onSelect: () => setRemoving(m) },
                        ],
                      },
                    ]}
                  />
                </div>
              ) : (
                <span className="type-body-small text-muted-foreground sm:text-right">{t(`companies.roles.${m.role}`)}</span>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
      {removing && (
        <AlertDialog
          open
          onOpenChange={(open) => !open && setRemoving(null)}
          title={t("companies.members.removeTitle", { name: nameOf(removing) })}
          description={t("companies.members.removeBody")}
          confirmLabel={t("companies.members.remove")}
          destructive
          onConfirm={() => {
            remove.mutate(removing.id);
            setRemoving(null);
          }}
        />
      )}
    </Card>
  );
}
