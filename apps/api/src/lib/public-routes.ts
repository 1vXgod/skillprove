import { API_BASE_PATH } from "@skillprove/shared";

/** The only versioned API paths reachable without a session token. Keep this list short. */
const PUBLIC_PATHS: ReadonlySet<string> = new Set([
  `${API_BASE_PATH}/health`,
  `${API_BASE_PATH}/health/ready`,
  // Authenticated by its signature, not by a session.
  `${API_BASE_PATH}/webhooks/clerk`,
  // A shared Skill Passport (M11a): authorised by the share token in a header, rate-limited per
  // hashed address, verified skills only. See app/api/v1/passport/route.ts.
  `${API_BASE_PATH}/passport`,
]);

export function requiresSession(pathname: string): boolean {
  const isVersioned = pathname === API_BASE_PATH || pathname.startsWith(`${API_BASE_PATH}/`);
  return isVersioned && !PUBLIC_PATHS.has(pathname.replace(/\/+$/, ""));
}
