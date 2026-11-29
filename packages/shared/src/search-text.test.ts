import { describe, expect, it } from "vitest";
import { foldSearchText } from "./search-text";

describe("foldSearchText", () => {
  it("drops Albanian marks and case, so plain letters match", () => {
    expect(foldSearchText("Të dhëna")).toBe("te dhena");
    expect(foldSearchText("Ç'është")).toBe("c'eshte");
    expect(foldSearchText("  Analizë   e Të Dhënave ")).toBe("analize e te dhenave");
  });

  it("leaves plain text and symbols alone apart from case", () => {
    expect(foldSearchText("C#")).toBe("c#");
    expect(foldSearchText("Node.js")).toBe("node.js");
  });
});
