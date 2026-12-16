import { describe, expect, it } from "vitest";
import { orderForAttempt, seededShuffle } from "./shuffle";

const ids = Array.from({ length: 30 }, (_, i) => `q${i + 1}`);
const sorted = (items: readonly string[]) => [...items].sort();

describe("seededShuffle", () => {
  it("is the same for the same seed and keeps every item once", () => {
    const first = seededShuffle(ids, "attempt-1");
    expect(seededShuffle(ids, "attempt-1")).toEqual(first);
    expect(sorted(first)).toEqual(sorted(ids));
  });

  it("differs between seeds and leaves the input unchanged", () => {
    const copy = [...ids];
    expect(seededShuffle(ids, "attempt-1")).not.toEqual(seededShuffle(ids, "attempt-2"));
    expect(ids).toEqual(copy);
  });

  it("does not leave the original order in place for most seeds", () => {
    const unchanged = Array.from({ length: 50 }, (_, i) => seededShuffle(ids, `seed-${i}`)).filter((order) => order.every((id, i) => id === ids[i]));
    expect(unchanged).toHaveLength(0);
  });

  it("puts each item first about equally often", () => {
    const four = ["A", "B", "C", "D"];
    const counts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
    for (let i = 0; i < 4000; i++) counts[seededShuffle(four, `seed-${i}`)[0]!]! += 1;
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(850);
  });
});

describe("orderForAttempt", () => {
  const choices = ["A", "B", "C", "D"].map((id) => ({ id, text: `Choice ${id}` }));
  type Q = { id: string; kind: string; choices?: { id: string; text: string }[] };
  const questions: Q[] = [...ids.slice(0, 10).map((id) => ({ id, kind: "multiple_choice", choices })), { id: "tf", kind: "true_false" }];

  it("is stable for one attempt and keeps IDs and choice text together", () => {
    const first = orderForAttempt("attempt-1", questions);
    expect(orderForAttempt("attempt-1", questions)).toEqual(first);
    expect(sorted(first.map((q) => q.id))).toEqual(sorted(questions.map((q) => q.id)));
    for (const q of first) {
      if (q.choices) for (const c of q.choices) expect(c.text).toBe(`Choice ${c.id}`);
    }
  });

  it("orders questions and choices differently for another attempt", () => {
    const a = orderForAttempt("attempt-1", questions);
    const b = orderForAttempt("attempt-2", questions);
    expect(a.map((q) => q.id)).not.toEqual(b.map((q) => q.id));
    const choiceOrder = (list: typeof a) => list.filter((q) => q.choices).map((q) => q.choices!.map((c) => c.id).join("")).join(",");
    expect(choiceOrder(a)).not.toEqual(choiceOrder(b));
  });

  it("shuffles each question's choices on their own and leaves true/false without choices", () => {
    const ordered = orderForAttempt("attempt-1", questions);
    const choiceOrders = new Set(ordered.filter((q) => q.choices).map((q) => q.choices!.map((c) => c.id).join("")));
    expect(choiceOrders.size).toBeGreaterThan(1);
    expect(ordered.find((q) => q.id === "tf")).toEqual({ id: "tf", kind: "true_false" });
  });
});
