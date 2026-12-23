import { createRouteMatcher } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { PROTECTED_ROUTES } from "./protected-routes";

// The same matcher the proxy builds, so this checks Clerk's own pattern rules, not a copy of them.
const isProtected = createRouteMatcher(PROTECTED_ROUTES);
const matches = (path: string) => isProtected(new NextRequest(new URL(path, "http://localhost:3000")));

describe("protected routes", () => {
  it("leave the public pages public", () => {
    for (const path of ["/", "/privacy", "/delete-account", "/passport", "/sign-in", "/sign-up"]) {
      expect(matches(path), path).toBe(false);
    }
  });

  it("protect the signed-in areas", () => {
    for (const path of ["/home", "/account", "/profile/account", "/company/jobs", "/take/abc"]) {
      expect(matches(path), path).toBe(true);
    }
  });

  it("would protect a deletion page under /account, which is why it lives at /delete-account", () => {
    expect(matches("/account-deletion")).toBe(true);
  });
});
