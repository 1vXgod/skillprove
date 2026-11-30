import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { glassMode, tabBarKind, type GlassMode, type GlassSettings, type GlassSupport } from "./glass";

/** What this device supports. It cannot change while the app runs, so it is read once. */
export const GLASS_SUPPORT: GlassSupport = (() => {
  const isIOS = Platform.OS === "ios";
  if (!isIOS) return { isIOS, liquidGlass: false, apiAvailable: false };
  try {
    return { isIOS, liquidGlass: isLiquidGlassAvailable(), apiAvailable: isGlassEffectAPIAvailable() };
  } catch {
    return { isIOS, liquidGlass: false, apiAvailable: false };
  }
})();

/** Native tabs with Liquid Glass on iOS 26 and later, today's tab bar elsewhere. Fixed for the session. */
export const TAB_BAR_KIND = tabBarKind(GLASS_SUPPORT);

/** The two iOS settings, kept current while the app runs. Both stay off elsewhere. */
function useGlassSettings(): GlassSettings {
  const [settings, setSettings] = useState<GlassSettings>({ reduceTransparency: false, increaseContrast: false });
  useEffect(() => {
    if (!GLASS_SUPPORT.isIOS) return;
    let active = true;
    void Promise.all([AccessibilityInfo.isReduceTransparencyEnabled(), AccessibilityInfo.isDarkerSystemColorsEnabled()]).then(([reduceTransparency, increaseContrast]) => {
      if (active) setSettings({ reduceTransparency, increaseContrast });
    });
    const transparency = AccessibilityInfo.addEventListener("reduceTransparencyChanged", (reduceTransparency) => setSettings((s) => ({ ...s, reduceTransparency })));
    const contrast = AccessibilityInfo.addEventListener("darkerSystemColorsChanged", (increaseContrast) => setSettings((s) => ({ ...s, increaseContrast })));
    return () => {
      active = false;
      transparency.remove();
      contrast.remove();
    };
  }, []);
  return settings;
}

/** Glass, solid, or solid with a stronger border, for this device and its settings right now. */
export function useGlassMode(): GlassMode {
  return glassMode(GLASS_SUPPORT, useGlassSettings());
}
