import { describe, expect, it } from "vitest";
import { glassMode, tabBarKind, type GlassSupport } from "./glass";

const ios26: GlassSupport = { isIOS: true, liquidGlass: true, apiAvailable: true };
const off = { reduceTransparency: false, increaseContrast: false };

describe("glassMode", () => {
  it("uses glass only on iOS with Liquid Glass and its API, with both settings off", () => {
    expect(glassMode(ios26, off)).toBe("glass");
    expect(glassMode({ ...ios26, liquidGlass: false }, off)).toBe("solid");
    expect(glassMode({ ...ios26, apiAvailable: false }, off)).toBe("solid");
    expect(glassMode({ isIOS: false, liquidGlass: false, apiAvailable: false }, off)).toBe("solid");
  });

  it("turns solid with Reduce Transparency, and solid with a stronger border with Increase Contrast", () => {
    expect(glassMode(ios26, { reduceTransparency: true, increaseContrast: false })).toBe("solid");
    expect(glassMode(ios26, { reduceTransparency: false, increaseContrast: true })).toBe("solid-contrast");
    expect(glassMode(ios26, { reduceTransparency: true, increaseContrast: true })).toBe("solid-contrast");
    // Older iPhones honour Increase Contrast on the solid surface too.
    expect(glassMode({ ...ios26, liquidGlass: false }, { reduceTransparency: false, increaseContrast: true })).toBe("solid-contrast");
  });

  it("checks every combination: glass needs all three supports and neither setting", () => {
    for (const isIOS of [true, false])
      for (const liquidGlass of [true, false])
        for (const apiAvailable of [true, false])
          for (const reduceTransparency of [true, false])
            for (const increaseContrast of [true, false]) {
              const mode = glassMode({ isIOS, liquidGlass, apiAvailable }, { reduceTransparency, increaseContrast });
              expect(mode === "glass").toBe(isIOS && liquidGlass && apiAvailable && !reduceTransparency && !increaseContrast);
              expect(mode === "solid-contrast").toBe(increaseContrast);
            }
  });
});

describe("tabBarKind", () => {
  it("uses native tabs only where Liquid Glass exists, whatever the accessibility settings", () => {
    expect(tabBarKind(ios26)).toBe("native");
    expect(tabBarKind({ ...ios26, liquidGlass: false })).toBe("js");
    expect(tabBarKind({ ...ios26, apiAvailable: false })).toBe("js");
    expect(tabBarKind({ isIOS: false, liquidGlass: true, apiAvailable: true })).toBe("js");
  });
});
