import { Directory, File, Paths } from "expo-file-system";
import { createDraftStore, type DraftFiles } from "./attempt-drafts";
import { readPreference, removePreference } from "./preference-store";

/*
 * Keeps a candidate's answers on the phone while they take an attempt, so closing the app or
 * losing the connection does not lose them. See attempt-drafts.ts for the rules.
 */
const folder = () => new Directory(Paths.document, "attempt-drafts");

const files: DraftFiles = {
  async read(name) {
    const file = new File(folder(), name);
    return file.exists ? file.text() : null;
  },
  async write(name, text) {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    // Written to a temporary file, then moved over the draft, so a crash mid-write never leaves half a draft.
    const temporary = new File(dir, `${name}.tmp`);
    await temporary.write(text);
    await temporary.move(new File(dir, name), { overwrite: true });
  },
  async remove(name) {
    const file = new File(folder(), name);
    if (file.exists) file.delete();
  },
  async list() {
    const dir = folder();
    return dir.exists ? dir.list().map((entry) => entry.name) : [];
  },
};

const store = createDraftStore(files, { read: readPreference, remove: removePreference });

export const loadAnswers = store.load;
export const saveAnswers = store.save;
export const clearAnswers = store.clear;
export const cleanUpDrafts = store.cleanUp;
