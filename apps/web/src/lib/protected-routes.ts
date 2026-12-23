/**
 * The pages the proxy sends signed-out visitors away from, as Clerk route patterns. Everything
 * else is public, so a new public page needs no entry here, but it must not start with one of
 * these prefixes: "/account(.*)" also matches "/account-deletion", which is why the deletion
 * page is /delete-account. protected-routes.test.ts keeps the public pages public.
 */
export const PROTECTED_ROUTES = ["/home(.*)", "/account(.*)", "/profile(.*)", "/skill-passport(.*)", "/take(.*)", "/company(.*)", "/invite(.*)"];
