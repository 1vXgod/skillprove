import { useAuth } from "@clerk/expo";
import { spacing } from "@skillprove/shared/design";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ApplicationCard, useMyApplications } from "../../components/jobs/applications";
import { JobCard } from "../../components/jobs/job-card";
import { QueryState } from "../../components/query-state";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { AppText, Button, EmptyState, Tabs } from "../../components/ui";
import { clerkPublishableKey } from "../../lib/auth-config";
import { queryKeys, useApiClient } from "../../lib/use-api";
import { useI18n } from "../../theme/preferences-provider";

type View_ = "forYou" | "saved" | "applied";

export default function JobsTab() {
  // Without sign-in configured the gate explains it; otherwise the queries live above Screen so
  // pull to refresh can reach them.
  if (!clerkPublishableKey) {
    return (
      <Screen tab>
        <SignedInGate>{null}</SignedInGate>
      </Screen>
    );
  }
  return <JobsScreen />;
}

/**
 * Open jobs of verified companies, best fit first, the jobs the user saved, and their applications
 * with each status (Milestone 10, slice 6). Fit is fit-v1,
 * computed live by the API from skills and logistics only.
 */
function JobsScreen() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const { isSignedIn } = useAuth();
  const [view, setView] = useState<View_>("forYou");

  const feed = useInfiniteQuery({
    queryKey: queryKeys.jobFeed(locale),
    queryFn: ({ pageParam }) => client.getJobFeed(pageParam ? { cursor: pageParam } : {}),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: isSignedIn === true,
    retry: false,
  });
  const saved = useQuery({ queryKey: queryKeys.savedJobs(locale), queryFn: client.listSavedJobs, enabled: isSignedIn === true && view === "saved", retry: false });
  const applied = useMyApplications(isSignedIn === true && view === "applied");
  const current = view === "forYou" ? feed : view === "saved" ? saved : applied;

  const header = (
    <View style={styles.gap}>
      <AppText variant="h1" accessibilityRole="header">
        {t("jobFeed.title")}
      </AppText>
      <AppText tone="mutedForeground">{t("jobFeed.description")}</AppText>
      <Tabs
        label={t("jobFeed.views")}
        value={view}
        onChange={setView}
        items={[
          { value: "forYou", label: t("jobFeed.forYou") },
          { value: "saved", label: t("jobFeed.saved") },
          { value: "applied", label: t("jobFeed.applied") },
        ]}
      />
    </View>
  );

  return (
    <Screen tab refresh={{ refreshing: current.isRefetching && !feed.isFetchingNextPage, onRefresh: () => void current.refetch() }}>
      <SignedInGate>
        {view === "forYou" ? (
          !feed.isSuccess ? (
            <QueryState query={feed} skeleton={[180, 180]} header={header} />
          ) : (
            <View style={styles.gap}>
              {header}
              <AppText variant="bodySmall" tone="mutedForeground">
                {t("jobFeed.liveNote")}
              </AppText>
              {feed.data.pages[0]?.items.length === 0 ? (
                <EmptyState
                  icon="briefcase"
                  title={t("jobFeed.empty")}
                  description={t("jobFeed.emptyDescription")}
                  action={<Button label={t("jobFeed.emptyAction")} size="sm" variant="outline" onPress={() => router.push({ pathname: "/skills", params: { view: "passport" } })} />}
                />
              ) : (
                feed.data.pages.flatMap((page) => page.items).map((job) => <JobCard key={job.id} job={job} />)
              )}
              {feed.hasNextPage && (
                <Button label={t("jobFeed.loadMore")} variant="outline" loading={feed.isFetchingNextPage} onPress={() => void feed.fetchNextPage()} fullWidth />
              )}
            </View>
          )
        ) : view === "saved" ? (
          !saved.isSuccess ? (
            <QueryState query={saved} skeleton={[180, 180]} header={header} />
          ) : (
            <View style={styles.gap}>
              {header}
              {saved.data.length === 0 ? (
                <EmptyState icon="bookmark" title={t("jobFeed.savedEmpty")} description={t("jobFeed.savedEmptyDescription")} />
              ) : (
                saved.data.map((job) => <JobCard key={job.id} job={job} />)
              )}
            </View>
          )
        ) : !applied.isSuccess ? (
          <QueryState query={applied} skeleton={[96, 96]} header={header} />
        ) : (
          <View style={styles.gap}>
            {header}
            {applied.data.length === 0 ? (
              <EmptyState icon="send" title={t("applications.emptyTitle")} description={t("applications.emptyBody")} />
            ) : (
              applied.data.map((application) => <ApplicationCard key={application.id} application={application} />)
            )}
          </View>
        )}
      </SignedInGate>
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { gap: spacing[4] } });
