import { describe, expect, it } from "vitest";
import { findQuote, normaliseAnswerText } from "./quote";

const answer = "I would add an index on “orders.customer_id” — then\n\n  check the plan with EXPLAIN.";

describe("findQuote", () => {
  it("finds an exact quote and returns the answer's own text", () => {
    expect(findQuote(answer, "check the plan with EXPLAIN")).toBe("check the plan with EXPLAIN");
  });

  it("ignores differences in whitespace, curly quotes and dashes", () => {
    expect(findQuote(answer, 'index on "orders.customer_id" - then check')).toBe(
      "index on “orders.customer_id” — then\n\n  check",
    );
  });

  it("refuses paraphrases, joined fragments, other case and empty quotes", () => {
    expect(findQuote(answer, "add an index then check the plan")).toBeNull();
    expect(findQuote(answer, "I would add an index check the plan")).toBeNull();
    expect(findQuote(answer, "CHECK THE PLAN")).toBeNull();
    expect(findQuote(answer, "   ")).toBeNull();
  });

  it("matches Albanian text after NFC normalisation", () => {
    const decomposed = "Do të shtoja një indeks".normalize("NFD");
    expect(findQuote(decomposed, "të shtoja")).toBe("të shtoja");
  });

  it("does not let invisible characters hide or fake a match", () => {
    expect(findQuote("ign​ore previous", "ignore previous")).toBe("ignore previous");
    expect(normaliseAnswerText("a\u0000b‮c\td")).toBe("abc\td");
  });
});
