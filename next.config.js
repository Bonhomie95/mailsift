const { withSentryConfig } = require("@sentry/nextjs/config");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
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
