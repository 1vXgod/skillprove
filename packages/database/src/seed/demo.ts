import { encodeQuestion } from "@skillprove/assessment-engine";
import { companyViewFit } from "@skillprove/shared";
import { candidateViewSchema, companyFitSchema, questionContentSchema, type QuestionContent } from "@skillprove/validation";
import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { AvailabilityStatus, DifficultyLevel, EmploymentType, ProfileVisibility, SelfReportedLevel, WorkMode } from "../generated/prisma/enums";
import type { QuestionRow } from "../repositories/assessments";
import { getProfilePreview } from "../repositories/candidate-view";
import { createJobApplication, withdrawJobApplication } from "../repositories/job-applications";
import { toFitJob } from "../repositories/job-feed";
import { getOpenJobPost } from "../repositories/job-posts";
import { skillName } from "../repositories/skills";
import { buildInvitationConsent, invitationRetakeNotice } from "../invitation-consent";
import { acceptAssessmentInvitation, declineAssessmentInvitation, expireInvitations, startInvitedAttempt } from "../repositories/assessment-invitations";
import { scoreAttempt } from "../repositories/attempt-scoring";
import { startAttempt, submitAttempt } from "../repositories/attempts";
import { assertExpectedBranch, checkTestDatabaseUrl, UnsafeTestDatabaseError } from "../test-database-guard";

/*
 * Development-only demo data (Milestones 7, 9 and 10): a demo company, six published, public, fully
 * objective assessments, four open jobs and applications from demo candidates, so the candidate
 * flow can be tried on a phone and the applicants pages on the web. Never run against
 * production. Accepted targets: a local database; a named, server-confirmed Neon branch that is
 * not an application database (the database-test rules); or the configured development
 * database (Neon `main`) when DEMO_ALLOW_DEV_DATABASE=1 opts in explicitly.
 */

const ACTION = "run the demo seed";

/** A Neon endpoint's pooled and direct hosts differ only by the "-pooler" suffix. */
function endpointOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^([^.]+)-pooler\./, "$1.");
  } catch {
    throw new UnsafeTestDatabaseError("a database URL could not be parsed.", ACTION);
  }
}

/** Hosts listed in PRODUCTION_DATABASE_HOSTS (comma-separated). Empty until production exists. */
export function parseProductionHosts(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/^([^.]+)-pooler\./, "$1."))
    .filter(Boolean);
}

/**
 * Throws unless the target is safe. Returns the Neon branch to confirm with the server, or null
 * for a local database or the opted-in development database. Production is always refused:
 * `NODE_ENV=production`, or any host in `productionHosts`, whatever else is set.
 */
export function checkDemoDatabaseUrl(options: {
  url: string;
  protectedUrls: readonly string[];
  allowedBranchId: string | undefined;
  nodeEnv: string | undefined;
  /** DEMO_ALLOW_DEV_DATABASE=1: the configured development database may be seeded. */
  allowDevDatabase: boolean;
  productionHosts: readonly string[];
}): { requiredBranchId: string | null } {
  if (options.nodeEnv === "production") throw new UnsafeTestDatabaseError("NODE_ENV is production.", ACTION);
  const endpoint = endpointOf(options.url);
  if (options.productionHosts.includes(endpoint)) {
    throw new UnsafeTestDatabaseError("the database is listed in PRODUCTION_DATABASE_HOSTS.", ACTION);
  }
  if (options.allowDevDatabase && options.protectedUrls.some((url) => endpointOf(url) === endpoint)) {
    return { requiredBranchId: null };
  }
  try {
    return checkTestDatabaseUrl(options);
  } catch (error) {
    if (error instanceof UnsafeTestDatabaseError) {
      const reason = error.reason.replace("TEST_DATABASE_URL", "DEMO_DATABASE_URL").replace("TEST_NEON_BRANCH_ID", "DEMO_NEON_BRANCH_ID");
      const hint = reason.includes("same endpoint") ? " For the development database, set DEMO_ALLOW_DEV_DATABASE=1." : "";
      throw new UnsafeTestDatabaseError(reason + hint, ACTION);
    }
    throw error;
  }
}

/** The server, not the URL, says which branch this is. */
export async function assertDemoBranch(client: PrismaClient, expected: string) {
  const [row] = await client.$queryRaw<{ branch: string | null }[]>`SELECT current_setting('neon.branch_id', true) AS branch`;
  try {
    assertExpectedBranch(row?.branch ?? null, expected);
  } catch {
    throw new UnsafeTestDatabaseError("the connected Neon branch is not DEMO_NEON_BRANCH_ID.", ACTION);
  }
}

export const DEMO_COMPANY_SLUG = "skillprove-demo";

type Choice = { id: string; text: string };
/** `difficulty` overrides the assessment's for one question, for assessments of mixed difficulty. */
type QuestionBase = { explanation: string; skill: string; difficulty?: DemoAssessment["difficulty"] };
type DemoQuestion =
  | (QuestionBase & { kind: "multiple_choice"; prompt: string; choices: Choice[]; correctChoiceId: string })
  | (QuestionBase & { kind: "multiple_select"; prompt: string; choices: Choice[]; correctChoiceIds: string[] })
  | (QuestionBase & { kind: "true_false"; prompt: string; correct: boolean });

export interface DemoAssessment {
  /** Fixed, so a second run finds the first one's rows instead of adding new ones. */
  id: string;
  title: string;
  description: string;
  language: "en" | "sq";
  difficulty: Exclude<DifficultyLevel, "EXPERT">;
  durationMinutes: number;
  maxAttempts: number;
  /** Skill slug to weight; weights total 100. */
  skills: Record<string, number>;
  questions: DemoQuestion[];
}

/** One rubric criterion per skill, so automatic scoring gives each criterion that skill's result. */
export const CRITERION_TITLES: Record<string, string> = { javascript: "JavaScript", sql: "SQL", react: "React", typescript: "TypeScript" };

/** Filled in so the editor shows complete criteria; automatic scoring itself needs neither. */
export const CRITERION_TEXT = {
  en: { description: "Measured by this assessment's objective questions for the skill.", scoringGuidance: "Scored automatically from the objective answers." },
  sq: { description: "Matet nga pyetjet objektive të këtij vlerësimi për këtë aftësi.", scoringGuidance: "Vlerësohet automatikisht nga përgjigjet objektive." },
} as const;

const abc = (...texts: string[]): Choice[] => texts.map((text, i) => ({ id: String.fromCharCode(65 + i), text }));

export const DEMO_ASSESSMENTS: readonly DemoAssessment[] = [
  {
    id: "de300000-0000-4000-8000-000000000001",
    title: "JavaScript basics",
    description: "Variables, types, arrays and functions.",
    language: "en",
    difficulty: "BEGINNER",
    durationMinutes: 10,
    maxAttempts: 3,
    skills: { javascript: 100 },
    questions: [
      { kind: "multiple_choice", skill: "javascript", prompt: "Which keyword declares a variable that cannot be reassigned?", choices: abc("var", "let", "const"), correctChoiceId: "C", explanation: "A const binding cannot be reassigned." },
      { kind: "true_false", skill: "javascript", prompt: "typeof null returns \"null\".", correct: false, explanation: "It returns \"object\", a long-standing quirk of the language." },
      { kind: "multiple_choice", skill: "javascript", prompt: "What does [1, 2, 3].map((n) => n * 2) return?", choices: abc("[2, 4, 6]", "[1, 2, 3]", "12"), correctChoiceId: "A", explanation: "map returns a new array with each element transformed." },
      { kind: "multiple_select", skill: "javascript", prompt: "Which of these values are falsy?", choices: abc("0", "\"\" (empty string)", "\"0\"", "[] (empty array)"), correctChoiceIds: ["A", "B"], explanation: "0 and the empty string are falsy; non-empty strings and all arrays are truthy." },
      { kind: "true_false", skill: "javascript", prompt: "=== compares values without converting their types.", correct: true, explanation: "Strict equality never converts types." },
    ],
  },
  {
    id: "de300000-0000-4000-8000-000000000002",
    title: "Pyetje SQL",
    description: "SELECT, WHERE, JOIN dhe grupimi i të dhënave.",
    language: "sq",
    difficulty: "INTERMEDIATE",
    durationMinutes: 10,
    maxAttempts: 2,
    skills: { sql: 100 },
    questions: [
      { kind: "multiple_choice", skill: "sql", prompt: "Cila fjalë kyçe filtron rreshtat pas grupimit me GROUP BY?", choices: abc("WHERE", "HAVING", "ORDER BY"), correctChoiceId: "B", explanation: "HAVING filtron grupet; WHERE filtron rreshtat para grupimit." },
      { kind: "true_false", skill: "sql", prompt: "INNER JOIN kthen edhe rreshtat që nuk kanë përputhje në tabelën tjetër.", correct: false, explanation: "Vetëm LEFT, RIGHT ose FULL JOIN i mbajnë rreshtat pa përputhje." },
      { kind: "multiple_select", skill: "sql", prompt: "Cilat janë funksione agregate?", choices: abc("COUNT", "SUM", "UPPER", "AVG"), correctChoiceIds: ["A", "B", "D"], explanation: "UPPER punon me një vlerë të vetme, jo me një grup." },
      { kind: "multiple_choice", skill: "sql", prompt: "Si i gjeni rreshtat ku kolona email është bosh (NULL)?", choices: abc("email = NULL", "email IS NULL", "email == ''"), correctChoiceId: "B", explanation: "NULL krahasohet me IS NULL, jo me =." },
    ],
  },
  {
    id: "de300000-0000-4000-8000-000000000003",
    title: "React with TypeScript",
    description: "Components, state and typing props.",
    language: "en",
    difficulty: "ADVANCED",
    durationMinutes: 15,
    maxAttempts: 2,
    skills: { react: 50, typescript: 50 },
    questions: [
      { kind: "multiple_choice", skill: "react", prompt: "Which hook runs code after a component renders?", choices: abc("useState", "useEffect", "useMemo"), correctChoiceId: "B", explanation: "useEffect runs after render; the others do not run side effects." },
      { kind: "true_false", skill: "react", prompt: "Calling a state setter changes the state variable immediately, within the same render.", correct: false, explanation: "The new value appears on the next render." },
      { kind: "multiple_select", skill: "react", prompt: "Which of these cause a component to re-render?", choices: abc("Its state changes", "Its parent re-renders", "A ref's .current changes"), correctChoiceIds: ["A", "B"], explanation: "Changing a ref does not trigger a render." },
      { kind: "multiple_choice", skill: "typescript", prompt: "Which type accepts any value but must be narrowed before use?", choices: abc("any", "unknown", "never"), correctChoiceId: "B", explanation: "unknown is the type-safe counterpart of any." },
      { kind: "true_false", skill: "typescript", prompt: "Type annotations are checked at runtime in the browser.", correct: false, explanation: "Types are erased when TypeScript compiles to JavaScript." },
      { kind: "multiple_choice", skill: "typescript", prompt: "How do you mark the prop `title` as optional?", choices: abc("title?: string", "title: string?", "optional title: string"), correctChoiceId: "A", explanation: "A question mark after the property name makes it optional." },
    ],
  },
  {
    // Ten questions for one skill: answering all of them reaches confidence 50, the minimum for
    // the Skill Passport to show a level, so a level can be seen in demos.
    id: "de300000-0000-4000-8000-000000000004",
    title: "JavaScript intermediate",
    description: "Scope, closures, promises, objects and array methods.",
    language: "en",
    difficulty: "INTERMEDIATE",
    durationMinutes: 20,
    maxAttempts: 3,
    skills: { javascript: 100 },
    questions: [
      { kind: "multiple_choice", skill: "javascript", prompt: "What does this log? for (var i = 0; i < 3; i++) setTimeout(() => console.log(i));", choices: abc("0 1 2", "3 3 3", "undefined three times"), correctChoiceId: "B", explanation: "var is function-scoped, so every callback sees the final value 3; let would give 0 1 2." },
      { kind: "true_false", skill: "javascript", prompt: "A closure can read variables of its outer function after that function has returned.", correct: true, explanation: "Closures keep a reference to the scope they were created in." },
      { kind: "multiple_choice", skill: "javascript", prompt: "What does Promise.all do when one of its promises rejects?", choices: abc("Waits for the rest, then resolves", "Rejects as soon as that promise rejects", "Ignores the rejected promise"), correctChoiceId: "B", explanation: "Promise.all rejects with the first rejection; Promise.allSettled waits for all." },
      { kind: "multiple_select", skill: "javascript", prompt: "Which array methods return a new array instead of changing the original?", choices: abc("map", "filter", "sort", "splice"), correctChoiceIds: ["A", "B"], explanation: "sort and splice change the array in place." },
      { kind: "multiple_choice", skill: "javascript", prompt: "Inside a regular function called as obj.method(), what is `this`?", choices: abc("obj", "The global object, always", "The function itself"), correctChoiceId: "A", explanation: "For a method call, this is the object before the dot." },
      { kind: "true_false", skill: "javascript", prompt: "Arrow functions have their own `this`.", correct: false, explanation: "Arrow functions use the `this` of the scope they were defined in." },
      { kind: "multiple_choice", skill: "javascript", prompt: "What is the value of [1, 2, 3].reduce((sum, n) => sum + n, 10)?", choices: abc("6", "16", "10"), correctChoiceId: "B", explanation: "reduce starts from 10 and adds 1, 2 and 3." },
      { kind: "multiple_select", skill: "javascript", prompt: "Which of these copy an object one level deep?", choices: abc("{ ...obj }", "Object.assign({}, obj)", "const copy = obj", "structuredClone(obj)"), correctChoiceIds: ["A", "B"], explanation: "Spread and Object.assign copy one level; assignment copies nothing, and structuredClone copies deeply." },
      { kind: "multiple_choice", skill: "javascript", prompt: "What does `await` do inside an async function?", choices: abc("Blocks the whole program until the promise settles", "Pauses that function until the promise settles", "Turns the promise into a callback"), correctChoiceId: "B", explanation: "Only the async function pauses; other code keeps running." },
      { kind: "true_false", skill: "javascript", prompt: "Object keys declared with `const obj = {}` cannot be changed.", correct: false, explanation: "const stops reassigning the variable, not changing the object it points to." },
    ],
  },
  {
    // Twelve questions for one skill, of mixed difficulty: answering all of them gives confidence
    // 60, so a good result shows a Skill Passport level and a medal in demos.
    id: "de300000-0000-4000-8000-000000000005",
    title: "SQL në praktikë",
    description: "Filtrim, JOIN, grupim, nënpyetje dhe indekse, nga më e lehta te më e vështira.",
    language: "sq",
    difficulty: "INTERMEDIATE",
    durationMinutes: 20,
    maxAttempts: 3,
    skills: { sql: 100 },
    questions: [
      { kind: "multiple_choice", skill: "sql", difficulty: "BEGINNER", prompt: "Cila komandë lexon të dhëna nga një tabelë?", choices: abc("SELECT", "INSERT", "UPDATE"), correctChoiceId: "A", explanation: "SELECT lexon; INSERT shton dhe UPDATE ndryshon rreshta." },
      { kind: "true_false", skill: "sql", difficulty: "BEGINNER", prompt: "ORDER BY name DESC i rendit emrat nga Z në A.", correct: true, explanation: "DESC rendit në rend zbritës." },
      { kind: "multiple_choice", skill: "sql", difficulty: "BEGINNER", prompt: "Si i merr vetëm 5 rreshtat e parë në PostgreSQL?", choices: abc("LIMIT 5", "TOP 5 pas FROM", "FIRST 5"), correctChoiceId: "A", explanation: "PostgreSQL përdor LIMIT; TOP është sintaksë e SQL Server." },
      { kind: "multiple_select", skill: "sql", difficulty: "BEGINNER", prompt: "Cilat kushte gjejnë qytetet Prishtinë ose Prizren?", choices: abc("city IN ('Prishtinë', 'Prizren')", "city = 'Prishtinë' OR city = 'Prizren'", "city = 'Prishtinë' AND city = 'Prizren'"), correctChoiceIds: ["A", "B"], explanation: "IN dhe OR japin të njëjtin rezultat; AND nuk përputhet kurrë me dy vlera njëherësh." },
      { kind: "multiple_choice", skill: "sql", prompt: "Çfarë kthen LEFT JOIN për një klient pa porosi?", choices: abc("Asnjë rresht për atë klient", "Klientin, me NULL në kolonat e porosisë", "Një gabim"), correctChoiceId: "B", explanation: "LEFT JOIN i mban të gjitha rreshtat e tabelës së majtë." },
      { kind: "true_false", skill: "sql", prompt: "COUNT(email) i numëron edhe rreshtat ku email është NULL.", correct: false, explanation: "COUNT(kolona) i anashkalon NULL; COUNT(*) numëron të gjitha rreshtat." },
      { kind: "multiple_choice", skill: "sql", prompt: "Si e gjen numrin e porosive për çdo klient?", choices: abc("SELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id", "SELECT customer_id, COUNT(*) FROM orders", "SELECT COUNT(customer_id) FROM orders ORDER BY customer_id"), correctChoiceId: "A", explanation: "GROUP BY krijon një grup për çdo klient, dhe COUNT numëron brenda grupit." },
      { kind: "multiple_select", skill: "sql", prompt: "Cilat nga këto mund të shkruhen në klauzolën HAVING?", choices: abc("COUNT(*) > 3", "SUM(total) >= 100", "Një kusht mbi kolonën e grupimit", "Një kusht mbi një kolonë që as grupohet, as agregohet"), correctChoiceIds: ["A", "B", "C"], explanation: "HAVING pranon agregate dhe kolonat e grupimit, por jo kolona të tjera të pa agreguara." },
      { kind: "multiple_choice", skill: "sql", difficulty: "ADVANCED", prompt: "Cila pyetje gjen klientët që nuk kanë asnjë porosi?", choices: abc("... WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)", "... WHERE c.id NOT IN (SELECT customer_id FROM orders WHERE customer_id = NULL)", "... INNER JOIN orders o ON o.customer_id = c.id WHERE o.id IS NULL"), correctChoiceId: "A", explanation: "NOT EXISTS me nënpyetje të lidhur është mënyra e sigurt; = NULL nuk përputhet kurrë dhe INNER JOIN nuk kthen klientë pa porosi." },
      { kind: "true_false", skill: "sql", difficulty: "ADVANCED", prompt: "Një indeks mbi (last_name, first_name) ndihmon edhe një kërkim vetëm sipas first_name.", correct: false, explanation: "Një indeks i përbërë ndihmon kryesisht kur kushti fillon me kolonën e parë." },
      { kind: "multiple_choice", skill: "sql", difficulty: "ADVANCED", prompt: "Çfarë bën ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC)?", choices: abc("Numëron porositë e çdo klienti nga më e reja", "Fshin porositë e dyfishta", "Grupon të gjitha porositë në një rresht"), correctChoiceId: "A", explanation: "Funksioni i dritares e rinis numërimin për çdo klient, pa i bashkuar rreshtat." },
      { kind: "multiple_select", skill: "sql", difficulty: "ADVANCED", prompt: "Cilat janë të vërteta për një transaksion?", choices: abc("ROLLBACK i anulon ndryshimet që nga BEGIN", "Ndryshimet bëhen të dukshme për të tjerët pas COMMIT", "Çdo SELECT brenda tij bllokon tabelën për të gjithë"), correctChoiceIds: ["A", "B"], explanation: "Një SELECT i zakonshëm nuk i bllokon lexuesit e tjerë." },
    ],
  },
  {
    id: "de300000-0000-4000-8000-000000000006",
    title: "TypeScript in practice",
    description: "Types, narrowing, generics and utility types, from basics to advanced.",
    language: "en",
    difficulty: "ADVANCED",
    durationMinutes: 20,
    maxAttempts: 3,
    skills: { typescript: 100 },
    questions: [
      { kind: "multiple_choice", skill: "typescript", difficulty: "BEGINNER", prompt: "Which annotation declares a list of numbers?", choices: abc("number[]", "number", "[number]"), correctChoiceId: "A", explanation: "number[] (or Array<number>) is a list; [number] is a one-element tuple." },
      { kind: "true_false", skill: "typescript", difficulty: "BEGINNER", prompt: "TypeScript can infer the type of `const n = 5` without an annotation.", correct: true, explanation: "Inference gives n the literal type 5." },
      { kind: "multiple_choice", skill: "typescript", difficulty: "BEGINNER", prompt: "Which type allows a value to be a string or undefined?", choices: abc("string | undefined", "string & undefined", "string?"), correctChoiceId: "A", explanation: "A union with | allows either type." },
      { kind: "multiple_select", skill: "typescript", difficulty: "BEGINNER", prompt: "Which of these can describe the shape of an object?", choices: abc("interface", "type alias", "enum"), correctChoiceIds: ["A", "B"], explanation: "Interfaces and type aliases describe shapes; an enum is a set of named constants." },
      { kind: "multiple_choice", skill: "typescript", difficulty: "INTERMEDIATE", prompt: "After `if (typeof value === \"string\")`, what is value's type inside the block?", choices: abc("string", "unknown", "It stays unchanged"), correctChoiceId: "A", explanation: "typeof checks narrow the type inside the block." },
      { kind: "true_false", skill: "typescript", difficulty: "INTERMEDIATE", prompt: "readonly on a property stops it from being reassigned through that type.", correct: true, explanation: "readonly is checked at compile time and prevents assignment." },
      { kind: "multiple_choice", skill: "typescript", difficulty: "INTERMEDIATE", prompt: "What does Partial<User> produce?", choices: abc("User with every property optional", "User without its methods", "A copy of User that cannot change"), correctChoiceId: "A", explanation: "Partial makes each property optional; Readonly stops changes." },
      { kind: "multiple_select", skill: "typescript", difficulty: "INTERMEDIATE", prompt: "Which of these narrow a union of { kind: \"a\" } | { kind: \"b\" }?", choices: abc("switch (x.kind)", "if (x.kind === \"a\")", "if (x instanceof Object)"), correctChoiceIds: ["A", "B"], explanation: "Checking the shared literal field narrows a discriminated union; instanceof Object does not." },
      { kind: "multiple_choice", skill: "typescript", prompt: "What is T in `function first<T>(items: T[]): T`, called as first([1, 2])?", choices: abc("number", "number[]", "unknown"), correctChoiceId: "A", explanation: "T is inferred from the array's element type." },
      { kind: "true_false", skill: "typescript", prompt: "A function whose return type is `never` can return normally.", correct: false, explanation: "never means the function never returns: it throws or loops forever." },
      { kind: "multiple_choice", skill: "typescript", prompt: "What does `keyof { id: number; name: string }` give?", choices: abc("\"id\" | \"name\"", "number | string", "string[]"), correctChoiceId: "A", explanation: "keyof gives the union of the property names." },
      { kind: "multiple_select", skill: "typescript", prompt: "Which are true of `satisfies`?", choices: abc("It checks a value against a type", "It keeps the value's more specific inferred type", "It converts the value at runtime"), correctChoiceIds: ["A", "B"], explanation: "satisfies only checks at compile time and keeps the narrower type." },
    ],
  },
];

interface DemoJob {
  /** Fixed, so a second run finds the first one's row instead of adding another. */
  id: string;
  title: string;
  description: string;
  language: "en" | "sq";
  workMode: "ONSITE" | "HYBRID" | "REMOTE";
  city: string | null;
  countryCode: "XK" | null;
  employmentType: "FULL_TIME" | "PART_TIME" | "CONTRACT" | "FREELANCE" | "INTERNSHIP";
  salary: { min: number | null; max: number | null; currency: "EUR"; period: "MONTH" | "HOUR" } | null;
  /** Skill slug to its requirement. Each job has at least one required skill. */
  skills: Record<string, { isRequired: boolean; minimumLevel: DifficultyLevel }>;
}

const required = (minimumLevel: DifficultyLevel) => ({ isRequired: true, minimumLevel });
const optional = (minimumLevel: DifficultyLevel) => ({ isRequired: false, minimumLevel });

/**
 * Open jobs of the demo company (Milestone 9), so the jobs feed, fit and "raise your fit" can be
 * tried. Remote and city jobs, required and optional skills, with and without salary. Their skills
 * overlap the demo assessments, so "raise your fit" links to something takeable.
 */
export const DEMO_JOBS: readonly DemoJob[] = [
  {
    id: "de400000-0000-4000-8000-000000000001",
    title: "Frontend developer (React)",
    description: "Build the screens of a web product with React and TypeScript, together with a designer and a backend developer. Demo job: not a real position.",
    language: "en",
    workMode: "HYBRID",
    city: "Prishtinë",
    countryCode: "XK",
    employmentType: "FULL_TIME",
    salary: { min: 1200, max: 1800, currency: "EUR", period: "MONTH" },
    skills: { react: required("ADVANCED"), typescript: required("INTERMEDIATE"), javascript: optional("ADVANCED") },
  },
  {
    id: "de400000-0000-4000-8000-000000000002",
    title: "Zhvillues/e backend (Node.js)",
    description: "Shkruaj API dhe pyetje SQL për një produkt që përdoret çdo ditë. Punë nga distanca. Punë demo: nuk është pozitë e vërtetë.",
    language: "sq",
    workMode: "REMOTE",
    city: null,
    countryCode: null,
    employmentType: "FULL_TIME",
    salary: null,
    skills: { javascript: required("INTERMEDIATE"), sql: required("INTERMEDIATE"), nodejs: optional("INTERMEDIATE"), typescript: optional("INTERMEDIATE") },
  },
  {
    id: "de400000-0000-4000-8000-000000000003",
    title: "Analist/e i të dhënave (SQL)",
    description: "Përgatit raporte javore nga baza e të dhënave dhe ndihmo ekipin të marrë vendime. Punë demo: nuk është pozitë e vërtetë.",
    language: "sq",
    workMode: "ONSITE",
    city: "Prizren",
    countryCode: "XK",
    employmentType: "PART_TIME",
    salary: { min: 700, max: 900, currency: "EUR", period: "MONTH" },
    skills: { sql: required("ADVANCED"), excel: optional("INTERMEDIATE"), "data-analysis": optional("BEGINNER") },
  },
  {
    id: "de400000-0000-4000-8000-000000000004",
    title: "JavaScript internship",
    description: "Three months of mentored work on small features and tests. Remote, for students and recent graduates. Demo job: not a real position.",
    language: "en",
    workMode: "REMOTE",
    city: null,
    countryCode: "XK",
    employmentType: "INTERNSHIP",
    salary: { min: 5, max: null, currency: "EUR", period: "HOUR" },
    skills: { javascript: required("BEGINNER"), git: optional("BEGINNER"), react: optional("BEGINNER") },
  },
];

/** A demo question as authoring content, parsed by the same schema the authoring API uses. */
export function demoQuestionContent(question: DemoQuestion, skillId: string, difficulty: DemoAssessment["difficulty"]): QuestionContent {
  const content: Record<string, unknown> = { ...question, skillId, difficulty: question.difficulty ?? difficulty, estimatedMinutes: 2 };
  delete content.skill;
  return questionContentSchema.parse(content);
}

/** Encodes a demo question exactly as the authoring API would store it. */
export function toRow(question: DemoQuestion, skillId: string, difficulty: DemoAssessment["difficulty"]) {
  const row = encodeQuestion(demoQuestionContent(question, skillId, difficulty)) as QuestionRow;
  return { ...row, options: row.options as Prisma.InputJsonValue, answerKey: row.answerKey as Prisma.InputJsonValue };
}

/**
 * Creates what is missing and leaves everything else alone: published versions cannot change,
 * and a second run must not add duplicates. Needs the skill taxonomy (`pnpm db:seed`) first.
 */
export async function seedDemoData(client: PrismaClient): Promise<{ created: number; existing: number }> {
  const slugs = [...new Set(DEMO_ASSESSMENTS.flatMap((a) => Object.keys(a.skills)))];
  const skills = await client.skill.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } });
  const skillId = new Map(skills.map((s) => [s.slug, s.id]));
  const missing = slugs.filter((slug) => !skillId.has(slug));
  if (missing.length > 0) throw new Error(`Skills ${missing.join(", ")} are missing. Run pnpm db:seed first.`);
  const idOf = (slug: string) => skillId.get(slug)!;

  const company = await client.company.upsert({
    where: { slug: DEMO_COMPANY_SLUG },
    create: { slug: DEMO_COMPANY_SLUG, name: "SkillProve Demo", description: "Demo data for development. Not a real company." },
    update: {},
  });

  let created = 0;
  for (const demo of DEMO_ASSESSMENTS) {
    if (await client.assessment.findUnique({ where: { id: demo.id }, select: { id: true } })) continue;
    await client.$transaction(async (tx) => {
      await tx.assessment.create({ data: { id: demo.id, ownerType: "COMPANY", ownerCompanyId: company.id, visibility: "PUBLIC" } });
      const version = await tx.assessmentVersion.create({
        data: {
          assessmentId: demo.id,
          version: 1,
          title: demo.title,
          description: demo.description,
          language: demo.language,
          format: "MULTIPLE_CHOICE",
          difficulty: demo.difficulty,
          assessmentType: "KNOWLEDGE",
          durationMinutes: demo.durationMinutes,
          maxAttempts: demo.maxAttempts,
          questions: { create: demo.questions.map((q, i) => ({ position: i + 1, ...toRow(q, idOf(q.skill), demo.difficulty) })) },
          skills: { create: Object.entries(demo.skills).map(([slug, weight]) => ({ skillId: idOf(slug), weight })) },
        },
      });
      const rubric = await tx.assessmentRubricVersion.create({
        data: {
          assessmentVersionId: version.id,
          version: 1,
          criteria: {
            create: Object.entries(demo.skills).map(([slug, weight]) => ({ key: slug, title: CRITERION_TITLES[slug] ?? slug, ...CRITERION_TEXT[demo.language], weight, skillId: idOf(slug) })),
          },
        },
      });
      const now = new Date();
      await tx.assessmentRubricVersion.update({ where: { id: rubric.id }, data: { publishedAt: now } });
      await tx.assessmentVersion.update({ where: { id: version.id }, data: { status: "PUBLISHED", publishedAt: now } });
    });
    created += 1;
  }
  return { created, existing: DEMO_ASSESSMENTS.length - created };
}

/**
 * Marks the demo company VERIFIED, if it is not already, so its jobs can be open. Only this
 * company: it is development data and says so in its description. There is no verification
 * request behind it (that would mean inventing a legal name and registration number), so this is
 * recorded in the audit log as SYSTEM with its own action.
 */
async function verifyDemoCompany(client: PrismaClient, companyId: string): Promise<boolean> {
  return client.$transaction(async (tx) => {
    const { count } = await tx.company.updateMany({ where: { id: companyId, slug: DEMO_COMPANY_SLUG, verificationStatus: { not: "VERIFIED" } }, data: { verificationStatus: "VERIFIED", verifiedAt: new Date() } });
    if (count === 0) return false;
    await tx.auditLog.create({ data: { action: "company.demo_verified", actorType: "SYSTEM", companyId, targetType: "company", targetId: companyId, metadata: { source: "demo_seed" } } });
    return true;
  });
}

/**
 * The demo company's open jobs. Each is created as a draft and then published, so the database's
 * publishing rules check it (verified company, a required skill, remote or a city). A job already
 * there is left alone, even if someone closed it: closed is final. Needs `seedDemoData` first.
 */
export async function seedDemoJobs(client: PrismaClient): Promise<{ created: number; existing: number; companyVerified: boolean }> {
  const company = await client.company.findUnique({ where: { slug: DEMO_COMPANY_SLUG }, select: { id: true } });
  if (!company) throw new Error("The demo company is missing. Run seedDemoData first.");
  const slugs = [...new Set(DEMO_JOBS.flatMap((j) => Object.keys(j.skills)))];
  const skills = await client.skill.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } });
  const skillId = new Map(skills.map((s) => [s.slug, s.id]));
  const missing = slugs.filter((slug) => !skillId.has(slug));
  if (missing.length > 0) throw new Error(`Skills ${missing.join(", ")} are missing. Run pnpm db:seed first.`);

  const companyVerified = await verifyDemoCompany(client, company.id);
  let created = 0;
  for (const job of DEMO_JOBS) {
    if (await client.jobPost.findUnique({ where: { id: job.id }, select: { id: true } })) continue;
    await client.$transaction(async (tx) => {
      await tx.jobPost.create({
        data: {
          id: job.id,
          companyId: company.id,
          title: job.title,
          description: job.description,
          language: job.language,
          workMode: job.workMode,
          city: job.city,
          countryCode: job.countryCode,
          employmentType: job.employmentType,
          salaryMin: job.salary?.min ?? null,
          salaryMax: job.salary?.max ?? null,
          salaryCurrency: job.salary?.currency ?? null,
          salaryPeriod: job.salary?.period ?? null,
          skills: { create: Object.entries(job.skills).map(([slug, s]) => ({ skillId: skillId.get(slug)!, ...s })) },
        },
      });
      await tx.jobPost.update({ where: { id: job.id }, data: { status: "OPEN", publishedAt: new Date() } });
      await tx.auditLog.create({ data: { action: "job_post.published", actorType: "SYSTEM", companyId: company.id, targetType: "job_post", targetId: job.id, metadata: { source: "demo_seed" } } });
    });
    created += 1;
  }
  return { created, existing: DEMO_JOBS.length - created, companyVerified };
}

/**
 * Adds an existing user to the demo company as an ADMIN, so the Company section and assessment
 * authoring can be tried. The user must have signed in once, so their account exists. Safe to
 * repeat: an active or suspended membership is left alone, whatever its role. A REMOVED one (the
 * user left or was removed) is made an active ADMIN again, since the seed is the only way back into
 * a demo company that may have no owner or admin left to invite. Development data only.
 */
export async function addDemoMember(client: PrismaClient, email: string): Promise<"added" | "rejoined" | "existing"> {
  const user = await client.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true } });
  if (!user) throw new Error("No user has that email. Sign in to SkillProve once with it, then run the demo seed again.");
  const company = await client.company.findUnique({ where: { slug: DEMO_COMPANY_SLUG }, select: { id: true } });
  if (!company) throw new Error("The demo company is missing. Run the demo seed without DEMO_MEMBER_EMAIL first.");

  const existing = await client.companyMember.findUnique({ where: { companyId_userId: { companyId: company.id, userId: user.id } }, select: { id: true, status: true } });
  if (existing?.status === "REMOVED") {
    await client.companyMember.update({ where: { id: existing.id }, data: { role: "ADMIN", status: "ACTIVE", removedAt: null } });
    return "rejoined";
  }
  if (existing) return "existing";
  await client.companyMember.create({ data: { companyId: company.id, userId: user.id, role: "ADMIN" } });
  return "added";
}

// ---------------------------------------------------------------------------
// Demo applications (Milestone 10, slice 8)
// ---------------------------------------------------------------------------

type DemoOutcome = "SUBMITTED" | "VIEWED" | "SHORTLISTED" | "DECLINED" | "WITHDRAWN";

interface DemoCandidate {
  /** Finds the candidate again on a later run. `.invalid` addresses can never receive or verify mail. */
  email: string;
  fullName: string;
  headline: string;
  city: string;
  privacy: Partial<Record<"showLocation" | "showContactEmail" | "showExperience" | "showEducation" | "showVerifiedSkills", boolean>> & { visibility: ProfileVisibility };
  availability: { status: AvailabilityStatus; workModes: WorkMode[]; employmentTypes: EmploymentType[] };
  /** Skill slug to self-reported level. */
  skills: Record<string, SelfReportedLevel>;
  experience?: { title: string; companyName: string; startDate: string; description: string };
  education?: { institution: string; degree: string; fieldOfStudy: string };
  /** The demo job applied to, and where the application ends up. */
  jobId: string;
  outcome: DemoOutcome;
}

/**
 * Demo candidates: accounts with no sign-in (no Clerk subject), so nobody can use them, with
 * "(demo)" in every name. Their privacy settings differ, so the applicants pages show shared and
 * not-shared sections; their applications cover every status.
 */
export const DEMO_CANDIDATES: readonly DemoCandidate[] = [
  {
    email: "demo.arta@skillprove-demo.invalid",
    fullName: "Arta Krasniqi (demo)",
    headline: "Frontend developer",
    city: "Prishtinë",
    privacy: { visibility: "VERIFIED_COMPANIES", showLocation: true, showContactEmail: true, showExperience: true, showVerifiedSkills: true },
    availability: { status: "ACTIVELY_LOOKING", workModes: ["HYBRID", "REMOTE"], employmentTypes: ["FULL_TIME"] },
    skills: { react: "ADVANCED", typescript: "INTERMEDIATE", javascript: "ADVANCED" },
    experience: { title: "Frontend developer", companyName: "Demo Shop", startDate: "2022-03-01", description: "Builds the checkout screens in React. Demo data." },
    jobId: "de400000-0000-4000-8000-000000000001",
    outcome: "SHORTLISTED",
  },
  {
    email: "demo.dren@skillprove-demo.invalid",
    fullName: "Dren Shala (demo)",
    headline: "Junior web developer",
    city: "Gjilan",
    privacy: { visibility: "PRIVATE" },
    availability: { status: "OPEN_TO_OFFERS", workModes: ["REMOTE"], employmentTypes: ["FULL_TIME", "PART_TIME"] },
    skills: { react: "INTERMEDIATE", javascript: "INTERMEDIATE" },
    jobId: "de400000-0000-4000-8000-000000000001",
    outcome: "SUBMITTED",
  },
  {
    email: "demo.vesa@skillprove-demo.invalid",
    fullName: "Vesa Morina (demo)",
    headline: "UI developer",
    city: "Pejë",
    privacy: { visibility: "ALL_COMPANIES", showLocation: true, showExperience: true },
    availability: { status: "OPEN_TO_OFFERS", workModes: ["HYBRID"], employmentTypes: ["FULL_TIME"] },
    skills: { react: "INTERMEDIATE", typescript: "BEGINNER", javascript: "ADVANCED" },
    jobId: "de400000-0000-4000-8000-000000000001",
    outcome: "WITHDRAWN",
  },
  {
    email: "demo.blerim@skillprove-demo.invalid",
    fullName: "Blerim Gashi (demo)",
    headline: "Zhvillues backend",
    city: "Ferizaj",
    privacy: { visibility: "VERIFIED_COMPANIES", showExperience: true, showVerifiedSkills: true },
    availability: { status: "ACTIVELY_LOOKING", workModes: ["REMOTE"], employmentTypes: ["FULL_TIME"] },
    skills: { javascript: "ADVANCED", sql: "ADVANCED", nodejs: "INTERMEDIATE" },
    experience: { title: "Zhvillues backend", companyName: "Demo Logjistika", startDate: "2021-09-01", description: "Mirëmban API-të e porosive. Të dhëna demo." },
    jobId: "de400000-0000-4000-8000-000000000002",
    outcome: "VIEWED",
  },
  {
    email: "demo.drita@skillprove-demo.invalid",
    fullName: "Drita Berisha (demo)",
    headline: "Analiste e të dhënave",
    city: "Prizren",
    privacy: { visibility: "VERIFIED_COMPANIES", showLocation: true, showEducation: true },
    availability: { status: "ACTIVELY_LOOKING", workModes: ["ONSITE", "HYBRID"], employmentTypes: ["PART_TIME"] },
    skills: { sql: "ADVANCED", excel: "EXPERT", "data-analysis": "INTERMEDIATE" },
    education: { institution: "Universiteti demo", degree: "Bachelor", fieldOfStudy: "Statistikë" },
    jobId: "de400000-0000-4000-8000-000000000003",
    outcome: "SUBMITTED",
  },
  {
    email: "demo.ilir@skillprove-demo.invalid",
    fullName: "Ilir Hoxha (demo)",
    headline: "Computer science student",
    city: "Mitrovicë",
    privacy: { visibility: "VERIFIED_COMPANIES", showLocation: true },
    availability: { status: "ACTIVELY_LOOKING", workModes: ["REMOTE"], employmentTypes: ["INTERNSHIP"] },
    skills: { javascript: "BEGINNER", git: "BEGINNER" },
    jobId: "de400000-0000-4000-8000-000000000004",
    outcome: "DECLINED",
  },
];

/** The demo candidate's account and profile, created once; a later run leaves them as they are. */
async function ensureDemoCandidate(client: PrismaClient, candidate: DemoCandidate, skillId: Map<string, string>): Promise<string> {
  const existing = await client.user.findUnique({ where: { email: candidate.email }, select: { id: true, candidateProfile: { select: { id: true } } } });
  if (existing?.candidateProfile) return existing.id;
  return client.$transaction(async (tx) => {
    const user = existing ?? (await tx.user.create({ data: { email: candidate.email, locale: "sq" }, select: { id: true } }));
    const { visibility, ...shown } = candidate.privacy;
    await tx.candidateProfile.create({
      data: {
        userId: user.id,
        fullName: candidate.fullName,
        headline: candidate.headline,
        city: candidate.city,
        countryCode: "XK",
        contactEmail: candidate.email,
        privacySettings: { create: { visibility, ...shown } },
        availability: { create: candidate.availability },
        experiences: candidate.experience ? { create: [{ ...candidate.experience, startDate: new Date(candidate.experience.startDate), isCurrent: true }] } : undefined,
        education: candidate.education ? { create: [candidate.education] } : undefined,
      },
    });
    for (const [slug, level] of Object.entries(candidate.skills)) {
      await tx.userSkill.create({ data: { userId: user.id, skillId: skillId.get(slug)!, selfReportedLevel: level } });
    }
    return user.id;
  });
}

/**
 * The consent record and fit snapshot exactly as applying through the API builds them
 * (`buildApplyPreview` in apps/api/src/lib/jobs/apply.ts): the candidate view as verified
 * companies see it, and the fit computed from that view alone. Null if the job is not open.
 */
async function demoApplicationInput(client: PrismaClient, userId: string, jobId: string) {
  const job = await getOpenJobPost(client, jobId);
  const profile = await getProfilePreview(client, userId, "sq");
  if (!job || !profile) return null;
  const shown = candidateViewSchema.parse(profile.view);
  const result = companyViewFit(toFitJob(job), shown);
  const names = new Map(job.skills.map((s) => [s.skillId, skillName(s.skill, "sq")]));
  const fit = companyFitSchema.parse({
    version: result.version,
    fit: result.fit,
    parts: result.parts,
    weights: result.weights,
    logistics: result.logistics,
    skills: result.skills.map((s) => ({ ...s, name: names.get(s.skillId) ?? s.skillId })),
  });
  const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;
  return {
    fit: { version: fit.version, fit: fit.fit, breakdown: json(fit) },
    consent: { consentedAt: new Date(), shown: json({ jobId: job.id, shown, fit }) },
  };
}

/**
 * Moves a demo application along allowed steps to its outcome. The company steps (viewed,
 * shortlisted, declined) are written directly and audited as SYSTEM with source demo_seed, like
 * `company.demo_verified`, since the demo company has no recruiter to act; the candidate is not
 * notified, as nobody can sign in as them. Withdrawing goes through the candidate function.
 */
async function moveDemoApplication(client: PrismaClient, application: { id: string; companyId: string; candidateUserId: string }, outcome: DemoOutcome) {
  if (outcome === "SUBMITTED") return;
  if (outcome === "WITHDRAWN") {
    await withdrawJobApplication(client, application.candidateUserId, application.id);
    return;
  }
  const steps: ("VIEWED" | "SHORTLISTED" | "DECLINED")[] = outcome === "VIEWED" ? ["VIEWED"] : ["VIEWED", outcome];
  for (const status of steps) {
    await client.$transaction(async (tx) => {
      const now = new Date();
      const dates = status === "VIEWED" ? { viewedAt: now } : status === "SHORTLISTED" ? { shortlistedAt: now } : { declinedAt: now };
      await tx.jobApplication.update({ where: { id: application.id }, data: { status, ...dates } });
      await tx.auditLog.create({
        data: { action: `job_application.${status.toLowerCase()}`, actorType: "SYSTEM", companyId: application.companyId, targetType: "job_application", targetId: application.id, metadata: { source: "demo_seed" } },
      });
    });
  }
}

/**
 * Applications from the demo candidates to the demo jobs, covering every status, so the applicants
 * pages can be tried. Each stores the same consent record and fit snapshot the API stores, and the
 * demo company members get the usual new-application notifications. Safe to repeat: a candidate
 * who has applied to their job is left alone, and a job that is no longer open is skipped. Needs
 * `seedDemoJobs` first.
 */
export async function seedDemoApplications(client: PrismaClient): Promise<{ created: number; existing: number; skipped: number }> {
  const slugs = [...new Set(DEMO_CANDIDATES.flatMap((c) => Object.keys(c.skills)))];
  const skills = await client.skill.findMany({ where: { slug: { in: slugs } }, select: { id: true, slug: true } });
  const skillId = new Map(skills.map((s) => [s.slug, s.id]));
  const missing = slugs.filter((slug) => !skillId.has(slug));
  if (missing.length > 0) throw new Error(`Skills ${missing.join(", ")} are missing. Run pnpm db:seed first.`);

  let created = 0;
  let existing = 0;
  let skipped = 0;
  for (const candidate of DEMO_CANDIDATES) {
    const userId = await ensureDemoCandidate(client, candidate, skillId);
    if (await client.jobApplication.findUnique({ where: { jobPostId_candidateUserId: { jobPostId: candidate.jobId, candidateUserId: userId } }, select: { id: true } })) {
      existing += 1;
      continue;
    }
    const input = await demoApplicationInput(client, userId, candidate.jobId);
    if (!input) {
      skipped += 1;
      continue;
    }
    const application = await createJobApplication(client, userId, candidate.jobId, input);
    await moveDemoApplication(client, { id: application.id, companyId: application.companyId, candidateUserId: userId }, candidate.outcome);
    created += 1;
  }
  return { created, existing, skipped };
}

/**
 * Milestone 12 demo data for the company's candidate discovery and invitations. An invite-only
 * assessment of the demo company: the ten JavaScript questions of "JavaScript intermediate" (enough
 * for confidence 50, so a level) and three React questions (not enough, so React stays "pending").
 */
export const DEMO_SCREENING: DemoAssessment = {
  id: "de300000-0000-4000-8000-000000000010",
  title: "JavaScript and React screening",
  description: "A short screening the demo company sends to candidates it invites.",
  language: "en",
  difficulty: "INTERMEDIATE",
  durationMinutes: 20,
  maxAttempts: 1,
  skills: { javascript: 70, react: 30 },
  questions: [
    ...DEMO_ASSESSMENTS.find((a) => a.id === "de300000-0000-4000-8000-000000000004")!.questions,
    ...DEMO_ASSESSMENTS.find((a) => a.id === "de300000-0000-4000-8000-000000000003")!.questions.filter((q) => q.skill === "react"),
  ],
};

/** Who is discoverable and which public assessments each has taken (all answered correctly). */
const DISCOVERY_PLAN: { email: string; publicAssessments: string[] }[] = [
  { email: "demo.arta@skillprove-demo.invalid", publicAssessments: ["de300000-0000-4000-8000-000000000004"] },
  { email: "demo.vesa@skillprove-demo.invalid", publicAssessments: ["de300000-0000-4000-8000-000000000004"] },
  { email: "demo.blerim@skillprove-demo.invalid", publicAssessments: ["de300000-0000-4000-8000-000000000004", "de300000-0000-4000-8000-000000000002"] },
  { email: "demo.drita@skillprove-demo.invalid", publicAssessments: [] },
  { email: "demo.ilir@skillprove-demo.invalid", publicAssessments: [] },
];

/** The correct answer to a demo question, in the form a submission stores. */
function correctAnswer(question: DemoQuestion): unknown {
  if (question.kind === "multiple_choice") return question.correctChoiceId;
  if (question.kind === "multiple_select") return question.correctChoiceIds;
  return question.correct;
}

/** Correct answers for an attempt's version, keyed by question ID, matched by position. */
async function correctAnswers(client: PrismaClient, assessmentVersionId: string, demo: DemoAssessment) {
  const questions = await client.assessmentQuestion.findMany({ where: { assessmentVersionId }, orderBy: { position: "asc" }, select: { id: true, position: true } });
  return Object.fromEntries(questions.map((q) => [q.id, correctAnswer(demo.questions[q.position - 1]!)]));
}

/** Submits an attempt with every answer correct and scores it with the normal scoring code. */
async function answerAndScore(client: PrismaClient, userId: string, attemptId: string, demo: DemoAssessment) {
  const attempt = await client.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { assessmentVersionId: true } });
  await submitAttempt(client, userId, attemptId, await correctAnswers(client, attempt.assessmentVersionId, demo));
  await scoreAttempt(client, attemptId);
}

/**
 * Makes five demo candidates discoverable (Dren stays private), gives three of them verified
 * scores through real attempts and scoring (Vesa keeps hers hidden), and adds the demo company's
 * invitations: Arta completed (JavaScript verified, React pending), Vesa accepted but not started,
 * Blerim pending, Drita declined (after an earlier invitation the company cancelled), Ilir expired,
 * so every status shows. Arta and Ilir are saved. Accepting, declining, starting, scoring and expiring use
 * the same functions as the API, so consent records, frozen results, notifications and audit
 * entries are the real ones; creating the invitations is written directly and audited as SYSTEM
 * with source demo_seed, like the applications, since the demo company has no recruiter to act.
 * Safe to repeat: everything is created only once. Needs `seedDemoApplications` first.
 */
export async function seedDemoDiscovery(client: PrismaClient): Promise<{ created: boolean }> {
  const company = await client.company.findUnique({ where: { slug: DEMO_COMPANY_SLUG }, select: { id: true } });
  if (!company) throw new Error("The demo company is missing. Run seedDemoData first.");
  // The screening assessment marks a finished run: a later run changes nothing, so edits made while trying the app stay.
  if (await client.assessment.findUnique({ where: { id: DEMO_SCREENING.id }, select: { id: true } })) return { created: false };

  const users = await client.user.findMany({ where: { email: { in: DEMO_CANDIDATES.map((c) => c.email) } }, select: { id: true, email: true, candidateProfile: { select: { id: true } } } });
  const userOf = (email: string) => {
    const user = users.find((u) => u.email === email);
    if (!user?.candidateProfile) throw new Error("Demo candidates are missing. Run seedDemoApplications first.");
    return { userId: user.id, profileId: user.candidateProfile.id };
  };

  for (const plan of DISCOVERY_PLAN) {
    const { userId, profileId } = userOf(plan.email);
    await client.candidatePrivacySettings.update({ where: { profileId }, data: { isDiscoverable: true } });
    for (const assessmentId of plan.publicAssessments) {
      if (await client.assessmentAttempt.findFirst({ where: { candidateUserId: userId, assessmentVersion: { assessmentId } }, select: { id: true } })) continue;
      const { attemptId } = await startAttempt(client, userId, assessmentId);
      await answerAndScore(client, userId, attemptId, DEMO_ASSESSMENTS.find((a) => a.id === assessmentId)!);
    }
  }

  const skills = await client.skill.findMany({ where: { slug: { in: Object.keys(DEMO_SCREENING.skills) } }, include: { translations: true } });
  const idOf = (slug: string) => skills.find((s) => s.slug === slug)!.id;
  const version = await client.$transaction(async (tx) => {
    await tx.assessment.create({ data: { id: DEMO_SCREENING.id, ownerType: "COMPANY", ownerCompanyId: company.id, visibility: "INVITE_ONLY" } });
    const created = await tx.assessmentVersion.create({
      data: {
        assessmentId: DEMO_SCREENING.id,
        version: 1,
        title: DEMO_SCREENING.title,
        description: DEMO_SCREENING.description,
        language: DEMO_SCREENING.language,
        format: "MULTIPLE_CHOICE",
        difficulty: DEMO_SCREENING.difficulty,
        assessmentType: "KNOWLEDGE",
        durationMinutes: DEMO_SCREENING.durationMinutes,
        maxAttempts: DEMO_SCREENING.maxAttempts,
        questions: { create: DEMO_SCREENING.questions.map((q, i) => ({ position: i + 1, ...toRow(q, idOf(q.skill), DEMO_SCREENING.difficulty) })) },
        skills: { create: Object.entries(DEMO_SCREENING.skills).map(([slug, weight]) => ({ skillId: idOf(slug), weight })) },
      },
    });
    const rubric = await tx.assessmentRubricVersion.create({
      data: {
        assessmentVersionId: created.id,
        version: 1,
        criteria: { create: Object.entries(DEMO_SCREENING.skills).map(([slug, weight]) => ({ key: slug, title: CRITERION_TITLES[slug] ?? slug, ...CRITERION_TEXT.en, weight, skillId: idOf(slug) })) },
      },
    });
    const now = new Date();
    await tx.assessmentRubricVersion.update({ where: { id: rubric.id }, data: { publishedAt: now } });
    await tx.assessmentVersion.update({ where: { id: created.id }, data: { status: "PUBLISHED", publishedAt: now } });
    return created;
  });
  const consentSkills = Object.keys(DEMO_SCREENING.skills).map((slug) => {
    const skill = skills.find((s) => s.slug === slug)!;
    return { skillId: skill.id, name: skillName(skill, "sq") };
  });

  const DAY = 86_400_000;
  const invite = async (email: string, options: { passingScore?: number; createdAt?: Date } = {}) => {
    const { userId } = userOf(email);
    const createdAt = options.createdAt ?? new Date();
    return client.$transaction(async (tx) => {
      const invitation = await tx.assessmentInvitation.create({
        data: {
          companyId: company.id,
          assessmentId: DEMO_SCREENING.id,
          assessmentVersionId: version.id,
          candidateUserId: userId,
          passingScore: options.passingScore ?? null,
          createdAt,
          deadline: new Date(createdAt.getTime() + 14 * DAY),
        },
      });
      await tx.auditLog.create({ data: { action: "assessment_invitation.created", actorType: "SYSTEM", companyId: company.id, targetType: "assessment_invitation", targetId: invitation.id, metadata: { source: "demo_seed" } } });
      return { ...invitation, userId };
    });
  };

  const questionCount = await client.assessmentQuestion.count({ where: { assessmentVersionId: version.id } });
  /** Accepts exactly the preview the API would show the candidate (in Albanian). */
  const acceptAsShown = async (invitation: Awaited<ReturnType<typeof invite>>) => {
    const consent = buildInvitationConsent(invitation, consentSkills, { questionCount, durationMinutes: DEMO_SCREENING.durationMinutes }, invitationRetakeNotice("sq"));
    await acceptAssessmentInvitation(client, invitation.userId, invitation.id, JSON.parse(JSON.stringify({ ...consent, consentedAt: new Date().toISOString() })) as Prisma.InputJsonObject);
  };

  // Arta: accepts, takes it and is scored.
  const arta = await invite("demo.arta@skillprove-demo.invalid", { passingScore: 60 });
  await acceptAsShown(arta);
  const { attemptId } = await startInvitedAttempt(client, arta.userId, arta.id);
  await answerAndScore(client, arta.userId, attemptId, DEMO_SCREENING);

  // Vesa: accepted, not started yet.
  await acceptAsShown(await invite("demo.vesa@skillprove-demo.invalid", { passingScore: 60 }));

  await invite("demo.blerim@skillprove-demo.invalid", { passingScore: 70 });

  // Drita: a first invitation the company cancelled (no wait follows a cancel), then a second she declined.
  // Cancelled as the API does it, but audited as SYSTEM, since the demo company has no recruiter to act.
  const cancelled = await invite("demo.drita@skillprove-demo.invalid", { createdAt: new Date(Date.now() - 3 * DAY) });
  await client.$transaction(async (tx) => {
    await tx.assessmentInvitation.update({ where: { id: cancelled.id }, data: { status: "CANCELLED", cancelledAt: new Date(Date.now() - 2 * DAY) } });
    await tx.auditLog.create({ data: { action: "assessment_invitation.cancelled", actorType: "SYSTEM", companyId: company.id, targetType: "assessment_invitation", targetId: cancelled.id, metadata: { source: "demo_seed" } } });
    await tx.notification.create({ data: { userId: cancelled.userId, type: "ASSESSMENT_INVITATION", template: "notifications.assessmentInvitationCancelled", payload: { invitationId: cancelled.id } } });
  });
  const drita = await invite("demo.drita@skillprove-demo.invalid");
  await declineAssessmentInvitation(client, drita.userId, drita.id);
  const ilir = await invite("demo.ilir@skillprove-demo.invalid", { createdAt: new Date(Date.now() - 20 * DAY) });
  await expireInvitations(client, { id: ilir.id }, new Date());

  for (const email of ["demo.arta@skillprove-demo.invalid", "demo.ilir@skillprove-demo.invalid"]) {
    await client.savedCandidate.create({ data: { companyId: company.id, candidateUserId: userOf(email).userId } });
  }
  return { created: true };
}
