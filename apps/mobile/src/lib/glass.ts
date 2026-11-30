/**
 * When the app uses iOS Liquid Glass. Pure, so every combination is tested; the hook in
 * use-glass.ts feeds it the device's answers.
 *
 * Liquid Glass needs iOS 26 or later (`liquidGlass`, from isLiquidGlassAvailable) and the runtime
 * API (`apiAvailable`, from isGlassEffectAPIAvailable; some iOS 26 betas lack it and crash).
 * Android and older iOS keep today's look.
 */
export interface GlassSupport {
  isIOS: boolean;
  liquidGlass: boolean;
  apiAvailable: boolean;
}

/** The iOS accessibility settings that turn glass into a solid surface. */
export interface GlassSettings {
  reduceTransparency: boolean;
  /** iOS "Increase Contrast" (React Native: darker system colours). */
  increaseContrast: boolean;
}

/** "solid-contrast" is the solid surface with a stronger border, for Increase Contrast. */
export type GlassMode = "glass" | "solid" | "solid-contrast";

export const supportsLiquidGlass = (support: GlassSupport) => support.isIOS && support.liquidGlass && support.apiAvailable;

export function glassMode(support: GlassSupport, settings: GlassSettings): GlassMode {
  if (settings.increaseContrast) return "solid-contrast";
  if (settings.reduceTransparency || !supportsLiquidGlass(support)) return "solid";
  return "glass";
}

/**
 * Native tabs (drawn by iOS, with Liquid Glass) where Liquid Glass exists, today's tab bar
 * everywhere else. Decided once at launch: Reduce Transparency does not swap it, because iOS makes
 * its own tab bar solid, and swapping navigators would reset every tab.
 */
export const tabBarKind = (support: GlassSupport): "native" | "js" => (supportsLiquidGlass(support) ? "native" : "js");
