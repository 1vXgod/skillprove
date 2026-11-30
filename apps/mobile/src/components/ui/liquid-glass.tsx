import { radius } from "@skillprove/shared/design";
import { GlassView } from "expo-glass-effect";
import { StyleSheet, View, type ViewProps } from "react-native";
import { useGlassMode } from "../../lib/use-glass";
import { useTheme } from "../../theme/preferences-provider";
import { shadowStyle } from "../../theme/styles";

/**
 * iOS Liquid Glass for bars and floating controls, never for content cards (those stay solid).
 * Not the same as `Card variant="glass"`, which is a translucent card drawn from design tokens.
 *
 * - On iOS 26 and later: regular glass in the app's theme. Only "regular": the phone test showed
 *   clear glass mixing with text behind it, and tinted glass making text hard to read.
 * - Elsewhere, and with "Reduce Transparency": the everyday card surface.
 * - With "Increase Contrast": that surface with a stronger border.
 *
 * Never fade it, or anything around it, with `opacity` below 1: Apple advises against it, and at
 * low opacity the glass stops rendering. Change `glassEffectStyle` with `animate` instead.
 */
export function LiquidGlass({ interactive = false, style, children, ...props }: ViewProps & { interactive?: boolean }) {
  const mode = useGlassMode();
  const { colors, theme } = useTheme();
  if (mode === "glass") {
    return (
      <GlassView glassEffectStyle="regular" isInteractive={interactive} colorScheme={theme} style={[styles.base, style]} {...props}>
        {children}
      </GlassView>
    );
  }
  const border = mode === "solid-contrast" ? { borderColor: colors.mutedForeground } : { borderColor: colors.border };
  return (
    <View style={[styles.base, styles.solid, { backgroundColor: colors.surface }, border, shadowStyle("card", theme), style]} {...props}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.xl },
  solid: { borderWidth: 1 },
});
