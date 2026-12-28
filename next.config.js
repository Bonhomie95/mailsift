const { withSentryConfig } = require("@sentry/nextjs/config");

// Sent on every page. No script/frame rules here: the ad network on the home
// page loads from rotating hosts, and a site-wide policy would break it.
const BASE_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

// Pages where people type or paste passwords: only our own code may run, and it
// may only talk to our own server. (Dev needs eval for hot reload.)
const STRICT_CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    const strict = [{ key: "Content-Security-Policy", value: STRICT_CSP }];
    return [
      { source: "/:path*", headers: BASE_HEADERS },
      // Later matches override the same header key.
      { source: "/login-sorter", headers: strict },
      { source: "/admin", headers: strict },
    ];
  },
  // Ship the offline IP→country table with the serverless function that reads
  // it (src/lib/ipCountry.ts). Harmless if the asset hasn't been built yet.
  outputFileTracingIncludes: {
    "/api/country": ["./src/data/ip-country.v4.bin"],
  },
};

// Single Sentry wrapper. Source maps upload only when SENTRY_AUTH_TOKEN is set,
// so local builds without it still succeed.
module.exports = withSentryConfig(nextConfig, {
  org: "bonhomie-inc",
  project: "mailsift",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  // Route Sentry through a Next.js rewrite to dodge ad-blockers.
  tunnelRoute: "/monitoring",
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  webpack: { automaticVercelMonitors: true },
});
