import { describe, expect, it } from "vitest";
import { passportLinkExpiry, passportLinkStatus, sharedSkills } from "./passport-share";

const now = new Date("2026-12-01T10:00:00.000Z");

describe("passportLinkExpiry", () => {
  it("adds the chosen days, or never expires", () => {
    expect(passportLinkExpiry(now, 30)?.toISOString()).toBe("2026-12-31T10:00:00.000Z");
    expect(passportLinkExpiry(now, 7)?.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(passportLinkExpiry(now, null)).toBeNull();
  });
});

describe("passportLinkStatus", () => {
  it("is revoked once revoked, expired from its expiry time, active otherwise", () => {
    expect(passportLinkStatus({ expiresAt: null, revokedAt: null }, now)).toBe("active");
    expect(passportLinkStatus({ expiresAt: new Date("2026-12-02T00:00:00Z"), revokedAt: null }, now)).toBe("active");
    expect(passportLinkStatus({ expiresAt: now, revokedAt: null }, now)).toBe("expired");
    expect(passportLinkStatus({ expiresAt: null, revokedAt: now }, now)).toBe("revoked");
  });
});

describe("sharedSkills", () => {
  it("shows level, medal, outdated marker and month only, best level first, and leaves off skills without a level", () => {
    const skills = sharedSkills([
      { name: "SQL", score: 72, confidence: 64, outdated: false, lastVerifiedAt: new Date("2026-11-04T10:00:00Z") },
      { name: "React", score: 85, confidence: 80, outdated: true, lastVerifiedAt: new Date("2026-10-15T10:00:00Z") },
      { name: "Python", score: 90, confidence: 30, outdated: false, lastVerifiedAt: new Date("2026-11-20T10:00:00Z") },
    ]);
    expect(skills.map((s) => s.name)).toEqual(["React", "SQL"]);
    expect(skills[0]).toEqual({ name: "React", level: "EXPERT", medal: "gold", outdated: true, lastVerifiedMonth: "2026-10" });
    expect(Object.keys(skills[1] ?? {})).toEqual(["name", "level", "medal", "outdated", "lastVerifiedMonth"]);
  });
});
