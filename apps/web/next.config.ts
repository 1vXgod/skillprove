import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Account and settings moved under Profile. Runs before the auth proxy, so old links keep working signed out too.
  async redirects() {
    return [{ source: "/account", destination: "/profile/account", permanent: false }];
  },
  transpilePackages: ["@skillprove/api-client", "@skillprove/assessment-engine", "@skillprove/permissions", "@skillprove/shared", "@skillprove/validation"],
};

export default config;
