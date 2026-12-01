import { Redirect, useLocalSearchParams } from "expo-router";

/** The old Tests tab address: the Skills tab's "Take a test" view, keeping `?assessmentId=`. */
export default function TakeRedirect() {
  const { assessmentId } = useLocalSearchParams<{ assessmentId?: string }>();
  return <Redirect href={{ pathname: "/skills", params: assessmentId ? { view: "take", assessmentId } : { view: "take" } }} />;
}
