import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const here = path.dirname(fileURLToPath(import.meta.url));
const backend = process.env.BACKEND_URL ?? "http://localhost:4000";

const config: NextConfig = {
  // zanahoria-shared is a file: dependency one level up.
  turbopack: { root: path.join(here, "..") },
  outputFileTracingRoot: path.join(here, ".."),
  // Same-origin API: the session cookie stays first-party.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default config;
