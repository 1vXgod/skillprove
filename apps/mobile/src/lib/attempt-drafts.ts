import { fromStored, toStored, type Answers } from "@skillprove/assessment-engine";
import type { AttemptQuestion } from "@skillprove/validation";

/*
 * Drafts of a candidate's answers on the phone (Milestone 13, decision 12): one JSON file per
 * attempt in the app's private storage, since written answers are far past the secure store's
 * 2 KB per value. Nothing reaches the server until submit. The files are not encrypted by the
 * app; they sit in its private folder under iOS's default file protection. A failed read or write
 * only loses the saved copy, never the answers on screen.
 *
 * The file access is passed in, so this logic is tested without a phone.
 */

export interface DraftFiles {
  read(name: string): Promise<string | null>;
  /** Must replace the file in one step (write a temporary file, then move it over the old one). */
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
  list(): Promise<string[]>;
}

/** Where drafts were kept before Milestone 13, read once and moved into a file. */
export interface LegacyDrafts {
  read(key: string): Promise<string | null>;
  remove(key: string): Promise<void>;
}

/** No attempt runs this long, so an older draft belongs to an attempt that is over. */
export const DRAFT_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

const fileFor = (attemptId: string) => `${attemptId}.json`;
const legacyKeyFor = (attemptId: string) => `attempt-answers.${attemptId}`;

interface DraftFile {
  savedAt: number;
  answers: unknown;
}

function parse(text: string | null): DraftFile | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<DraftFile>;
    return typeof value.savedAt === "number" ? { savedAt: value.savedAt, answers: value.answers } : null;
  } catch {
    return null;
  }
}

export function createDraftStore(files: DraftFiles, legacy: LegacyDrafts, now: () => number = Date.now) {
  const quietly = async <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await work();
    } catch {
      return fallback;
    }
  };

  async function save(attemptId: string, questions: readonly AttemptQuestion[], answers: Answers): Promise<boolean> {
    const body: DraftFile = { savedAt: now(), answers: toStored(questions, answers) };
    return quietly(async () => {
      await files.write(fileFor(attemptId), JSON.stringify(body));
      return true;
    }, false);
  }

  return {
    save,

    async load(attemptId: string, questions: readonly AttemptQuestion[]): Promise<Answers> {
      const draft = parse(await quietly(() => files.read(fileFor(attemptId)), null));
      if (draft) return fromStored(questions, draft.answers);
      // A draft from before the file store: move it across once.
      const old = await quietly(() => legacy.read(legacyKeyFor(attemptId)), null);
      if (!old) return {};
      let answers: Answers = {};
      try {
        answers = fromStored(questions, JSON.parse(old));
      } catch {
        // Unreadable: dropped below.
      }
      if (await save(attemptId, questions, answers)) await quietly(() => legacy.remove(legacyKeyFor(attemptId)), undefined);
      return answers;
    },

    /** After submit, or once the attempt is over. Removes the old secure-store copy too. */
    async clear(attemptId: string): Promise<void> {
      await quietly(() => files.remove(fileFor(attemptId)), undefined);
      await quietly(() => legacy.remove(legacyKeyFor(attemptId)), undefined);
    },

    /** Removes drafts of attempts that are over: older than any attempt can last, or unreadable. */
    async cleanUp(keepAttemptId?: string): Promise<void> {
      const names = await quietly(() => files.list(), [] as string[]);
      for (const name of names) {
        if (keepAttemptId && name.startsWith(fileFor(keepAttemptId))) continue;
        // A temporary file left by a write that never finished.
        if (name.endsWith(".tmp")) {
          await quietly(() => files.remove(name), undefined);
          continue;
        }
        if (!name.endsWith(".json")) continue;
        const draft = parse(await quietly(() => files.read(name), null));
        if (!draft || now() - draft.savedAt > DRAFT_MAX_AGE_MS) await quietly(() => files.remove(name), undefined);
      }
    },
  };
}
