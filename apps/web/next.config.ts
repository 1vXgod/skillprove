import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Account and settings moved under Profile. Runs before the auth proxy, so old links keep working signed out too.
  // The shared Skill Passport page: never indexed, and no referrer, so its secret URL fragment
  // cannot leak to other sites. The page also sets both as meta tags.
  async headers() {
    return [{ source: "/passport", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }] }];
  },
  async redirects() {
    return [{ source: "/account", destination: "/profile/account", permanent: false }];
  },
  transpilePackages: ["@skillprove/api-client", "@skillprove/assessment-engine", "@skillprove/permissions", "@skillprove/shared", "@skillprove/validation"],
};

export default config;
