import { Redirect } from "expo-router";

/** The old Passport tab address: the Skills tab's "Passport" view. */
export default function SkillPassportRedirect() {
  return <Redirect href={{ pathname: "/skills", params: { view: "passport" } }} />;
}
