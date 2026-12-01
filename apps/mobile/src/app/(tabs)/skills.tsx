import { spacing } from "@skillprove/shared/design";
import { router, useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Screen } from "../../components/shell/screen";
import { SignedInGate } from "../../components/shell/signed-in-gate";
import { PassportView } from "../../components/skills/passport-view";
import { TakeView } from "../../components/skills/take-view";
import { Tabs } from "../../components/ui";
import { skillsView, type SkillsView } from "../../lib/tabs";
import { useI18n } from "../../theme/preferences-provider";

/**
 * The Skills tab (Milestone 11a): the Skill Passport and taking assessments together, as two
 * views like Jobs. `?view=take` opens the tests, and `?assessmentId=` there offers that assessment
 * with its usual confirmation. The old /skill-passport and /take addresses redirect here.
 */
export default function SkillsScreen() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{ view?: string }>();
  const view = skillsView(params.view);
  return (
    <Screen tab>
      <SignedInGate>
        <View style={styles.gap}>
          <Tabs
            label={t("skills.views")}
            value={view}
            onChange={(next: SkillsView) => router.setParams({ view: next })}
            items={[
              { value: "passport", label: t("skills.passport") },
              { value: "take", label: t("skills.take") },
            ]}
          />
          {view === "take" ? <TakeView /> : <PassportView />}
        </View>
      </SignedInGate>
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { gap: spacing[4] } });
