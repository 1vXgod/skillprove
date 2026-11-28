import { afterEach, describe, expect, it, vi } from "vitest";
import { describeError, unavailable, withErrorHandling } from "./http";

class PrismaClientKnownRequestError extends Error {
  override name = "PrismaClientKnownRequestError";
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

describe("describeError", () => {
  it("keeps the class, the Prisma code and the reason", () => {
    const error = new PrismaClientKnownRequestError(
      "\nInvalid `tx.user.create()` invocation in\nC:\\app\\identity.ts:45:43\n\nTransaction API error: Unable to start a transaction in the given time.",
      "P2028",
    );
    expect(describeError(error)).toEqual({
      name: "PrismaClientKnownRequestError",
      code: "P2028",
      message: "Transaction API error: Unable to start a transaction in the given time.",
    });
  });

  it("uses the cause's code when the error has none", () => {
    const error = new Error("Connection terminated due to connection timeout", { cause: { code: "ETIMEDOUT" } });
    expect(describeError(error)).toMatchObject({ name: "Error", code: "ETIMEDOUT" });
  });

  it("redacts URLs, tokens, keys, emails and quoted values", () => {
    const message = [
      "failed postgresql://user:npg_hunter2@ep-x-pooler.neon.tech/db?sslmode=verify-full",
      "Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.c2ln",
      "sk_test_abc123 whsec_xyz789 person@example.com value 'Arlind Jashari'",
    ].join(" ");
    const { message: logged } = describeError(new Error(message));
    for (const secret of ["npg_hunter2", "neon.tech", "eyJ", "sk_test", "whsec_", "person@", "Arlind"]) {
      expect(logged).not.toContain(secret);
    }
    expect(logged).toContain("<url>");
    expect(logged).toContain("<email>");
  });

  it("ignores codes that are not plain identifiers, and caps the length", () => {
    const error = Object.assign(new Error("x".repeat(500)), { code: "not a code; postgres://x" });
    const described = describeError(error);
    expect(described.code).toBeUndefined();
    expect(described.message).toHaveLength(200);
  });

  it("describes non-Error values by type only", () => {
    expect(describeError("postgres://user:secret@host")).toEqual({ name: "string" });
  });
});

describe("withErrorHandling", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs diagnostics but answers with a generic 500", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = withErrorHandling(() => {
      throw new PrismaClientKnownRequestError("Unique constraint failed on person@example.com", "P2002");
    });
    const response = await handler();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      success: false,
      error: { code: "INTERNAL_ERROR", message: "Something went wrong." },
    });
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("P2002");
    expect(logged).toContain("PrismaClientKnownRequestError");
    expect(logged).not.toContain("person@example.com");
  });

  it("returns expected errors as they are, without logging", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await withErrorHandling(() => {
      throw unavailable();
    })();
    expect(response.status).toBe(503);
    expect(log).not.toHaveBeenCalled();
  });

  it("tells a job with no retries left apart from other job conflicts", async () => {
    const respond = async (reason: string) => {
      const error = Object.assign(new Error("Assessment data error"), { name: "AssessmentDataError", reason });
      const response = await withErrorHandling(() => {
        throw error;
      })();
      return [response.status, ((await response.json()) as { error: { code: string } }).error.code];
    };
    expect(await respond("retries_exhausted")).toEqual([409, "RETRIES_EXHAUSTED"]);
    expect(await respond("job_state")).toEqual([409, "CONFLICT"]);
  });

  it("maps each attempt failure to a fixed response the app can act on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const respond = async (reason: string) => {
      const error = Object.assign(new Error("Attempt data error"), { name: "AttemptDataError", reason });
      const response = await withErrorHandling(() => {
        throw error;
      })();
      const body = (await response.json()) as { error: { code: string } };
      return [response.status, body.error.code];
    };
    expect(await respond("not_found")).toEqual([404, "NOT_FOUND"]);
    expect(await respond("profile_required")).toEqual([409, "PROFILE_REQUIRED"]);
    expect(await respond("attempts_exhausted")).toEqual([409, "ATTEMPTS_EXHAUSTED"]);
    expect(await respond("expired")).toEqual([409, "ATTEMPT_EXPIRED"]);
    expect(await respond("not_in_progress")).toEqual([409, "CONFLICT"]);
    expect(await respond("not_submitted")).toEqual([409, "CONFLICT"]);
    expect(await respond("something_else")).toEqual([500, "INTERNAL_ERROR"]);
  });

  it("maps each company failure, with 403 for an unverified email and 429 for the daily limit", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const respond = async (reason: string, field?: string) => {
      const error = Object.assign(new Error("Company data error"), { name: "CompanyDataError", reason, field });
      const response = await withErrorHandling(() => {
        throw error;
      })();
      const body = (await response.json()) as { error: { code: string; fields?: Record<string, string> } };
      return [response.status, body.error.code, body.error.fields ?? null];
    };
    expect(await respond("email_unverified")).toEqual([403, "EMAIL_UNVERIFIED", null]);
    expect(await respond("limit")).toEqual([429, "RATE_LIMITED", null]);
    expect(await respond("not_found")).toEqual([404, "NOT_FOUND", null]);
    expect(await respond("stale")).toEqual([409, "CONFLICT", null]);
    expect(await respond("duplicate", "slug")).toEqual([409, "CONFLICT", { slug: "duplicate" }]);
    expect(await respond("forbidden", "self")).toEqual([403, "FORBIDDEN", null]);
    expect(await respond("last_owner")).toEqual([409, "LAST_OWNER", null]);
    expect(await respond("invitation_invalid")).toEqual([404, "INVITATION_INVALID", null]);
    expect(await respond("email_mismatch")).toEqual([403, "INVITATION_EMAIL_MISMATCH", null]);
    expect(await respond("already_member")).toEqual([409, "ALREADY_MEMBER", null]);
    expect(await respond("limit", "invitations")).toEqual([429, "RATE_LIMITED", null]);
    expect(await respond("something_else")).toEqual([500, "INTERNAL_ERROR", null]);
  });
});
