import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const monorepoRoot = path.resolve(currentDir, "../..");

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: [
    "@workspace/auth",
    "@workspace/db",
    "@workspace/mail",
    "@workspace/ui",
  ],
  serverExternalPackages: ["pg", "@prisma/adapter-pg", "nodemailer"],
  experimental: {
    agentFeedback: true,
    proxyClientMaxBodySize: "512mb",
  },
  cacheComponents: true,
  partialPrefetching: true,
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
