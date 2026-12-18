import path from "node:path";
import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// CSP for a Next.js App Router app without nonces: Next injects inline bootstrap scripts, so
// 'unsafe-inline' is required for script-src (no remote script origins are allowed). 'unsafe-eval' is
// only needed by React dev tooling. Styles allow 'unsafe-inline' for Next/Tailwind injected <style>.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isProd ? "" : " ws: wss:"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProd ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProd ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  transpilePackages: ["@alg/core", "@alg/db", "@alg/odds"],
  serverExternalPackages: ["@electric-sql/pglite"],
  // Monorepo: trace server files from the repo root, and ship the migration SQL with every server route
  // (it is read from disk by src/server/db.ts at runtime, so the tracer can't discover it on its own).
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  outputFileTracingIncludes: {
    "/**": ["../../packages/db/drizzle/*.sql", "../../packages/db/drizzle/meta/_journal.json"],
  },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
