import { colors } from "@skillprove/shared/design";
import { create } from "qrcode/lib/core/qrcode";
import { useMemo } from "react";
import Svg, { Path, Rect } from "react-native-svg";

/** Modules of quiet zone around the code, as scanners expect. */
const QUIET = 4;

/**
 * A QR code drawn with react-native-svg from qrcode's pure-JS core. Always dark on light (the
 * light palette in both themes), since scanners need the contrast. Decorative for screen readers:
 * the same link is shown as text next to it.
 */
export function QrCode({ value, size }: { value: string; size: number }) {
  const { path, count } = useMemo(() => {
    const { modules } = create(value, { errorCorrectionLevel: "M" });
    let d = "";
    for (let row = 0; row < modules.size; row++) {
      for (let col = 0; col < modules.size; col++) {
        if (modules.get(row, col)) d += `M${col + QUIET} ${row + QUIET}h1v1h-1z`;
      }
    }
    return { path: d, count: modules.size + QUIET * 2 };
  }, [value]);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${count} ${count}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect width={count} height={count} fill={colors.light.surface} />
      <Path d={path} fill={colors.light.foreground} />
    </Svg>
  );
}
