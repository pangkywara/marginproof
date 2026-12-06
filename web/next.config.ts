import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Earlier screen addresses keep working.
  async redirects() {
    return [
      { source: "/findings", destination: "/audit", permanent: true },
      { source: "/fix", destination: "/audit/fix", permanent: true },
      { source: "/safe-prices", destination: "/audit/prices", permanent: true },
      { source: "/benchmark", destination: "/how", permanent: true },
      { source: "/translate", destination: "/rules", permanent: true },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
