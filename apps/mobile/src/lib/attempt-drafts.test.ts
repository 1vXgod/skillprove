import type { AttemptQuestion } from "@skillprove/validation";
import { describe, expect, it } from "vitest";
import { createDraftStore, DRAFT_MAX_AGE_MS, type DraftFiles, type LegacyDrafts } from "./attempt-drafts";

const ATTEMPT = "a1111111-1111-4111-8111-111111111111";
const short: AttemptQuestion = { id: "44444444-4444-4444-8444-444444444444", position: 1, kind: "short_answer", prompt: "Why?", maxChars: 1500 };
const tf: AttemptQuestion = { id: "22222222-2222-4222-8222-222222222222", position: 2, kind: "true_false", prompt: "True?" };
const questions = [short, tf];
const long = "Një përgjigje e gjatë. ".repeat(60).trim();

/** An in-memory folder that records every write, and can be told to fail. */
function memoryFiles() {
  const files = new Map<string, string>();
  const writes: string[] = [];
  let failing = false;
  const api: DraftFiles = {
    async read(name) {
      return files.get(name) ?? null;
    },
    async write(name, text) {
      if (failing) throw new Error("disk full");
      writes.push(name);
      files.set(name, text);
    },
    async remove(name) {
      files.delete(name);
    },
    async list() {
      return [...files.keys()];
    },
  };
  return { api, files, writes, fail: (value: boolean) => (failing = value) };
}

function memoryLegacy(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const api: LegacyDrafts = {
    async read(key) {
      return values.get(key) ?? null;
    },
    async remove(key) {
      values.delete(key);
    },
  };
  return { api, values };
}

describe("phone drafts", () => {
  it("saves long written answers to one file per attempt and reads them back", async () => {
    const disk = memoryFiles();
    const store = createDraftStore(disk.api, memoryLegacy().api, () => 1000);
    expect(long.length).toBeGreaterThan(1200);
    expect(await store.save(ATTEMPT, questions, { [short.id]: long, [tf.id]: false })).toBe(true);
    expect([...disk.files.keys()]).toEqual([`${ATTEMPT}.json`]);
    expect(await store.load(ATTEMPT, questions)).toEqual({ [short.id]: long, [tf.id]: false });
  });

  it("deletes the draft on submit, including any old secure-store copy", async () => {
    const disk = memoryFiles();
    const legacy = memoryLegacy({ [`attempt-answers.${ATTEMPT}`]: "{}" });
    const store = createDraftStore(disk.api, legacy.api);
    await store.save(ATTEMPT, questions, { [short.id]: "Draft" });
    await store.clear(ATTEMPT);
    expect(disk.files.size).toBe(0);
    expect(legacy.values.size).toBe(0);
    expect(await store.load(ATTEMPT, questions)).toEqual({});
  });

  it("moves a draft from the secure store into a file once", async () => {
    const disk = memoryFiles();
    const legacy = memoryLegacy({ [`attempt-answers.${ATTEMPT}`]: JSON.stringify({ "2": true }) });
    const store = createDraftStore(disk.api, legacy.api);
    expect(await store.load(ATTEMPT, questions)).toEqual({ [tf.id]: true });
    expect(disk.files.has(`${ATTEMPT}.json`)).toBe(true);
    expect(legacy.values.size).toBe(0);
  });

  it("keeps the old copy when the file cannot be written, and reports a failed save", async () => {
    const disk = memoryFiles();
    disk.fail(true);
    const legacy = memoryLegacy({ [`attempt-answers.${ATTEMPT}`]: JSON.stringify({ "2": true }) });
    const store = createDraftStore(disk.api, legacy.api);
    expect(await store.load(ATTEMPT, questions)).toEqual({ [tf.id]: true });
    expect(legacy.values.size).toBe(1);
    expect(await store.save(ATTEMPT, questions, { [tf.id]: false })).toBe(false);
  });

  it("drops unreadable drafts and answers that no longer fit", async () => {
    const disk = memoryFiles();
    const store = createDraftStore(disk.api, memoryLegacy().api);
    disk.files.set(`${ATTEMPT}.json`, "{not json");
    expect(await store.load(ATTEMPT, questions)).toEqual({});
    disk.files.set(`${ATTEMPT}.json`, JSON.stringify({ savedAt: 1, answers: { "1": 5, "2": "yes" } }));
    expect(await store.load(ATTEMPT, questions)).toEqual({});
  });

  it("cleans up drafts of attempts that are over, and leftover temporary files, but keeps the open one", async () => {
    const disk = memoryFiles();
    let now = 0;
    const store = createDraftStore(disk.api, memoryLegacy().api, () => now);
    await store.save("old", questions, { [tf.id]: true });
    await store.save(ATTEMPT, questions, { [tf.id]: true });
    disk.files.set("recent.json", JSON.stringify({ savedAt: DRAFT_MAX_AGE_MS, answers: {} }));
    disk.files.set("broken.json", "x");
    disk.files.set("other.json.tmp", "half");
    now = DRAFT_MAX_AGE_MS + 1;
    await store.cleanUp(ATTEMPT);
    expect([...disk.files.keys()].sort()).toEqual([`${ATTEMPT}.json`, "recent.json"]);
  });
});
