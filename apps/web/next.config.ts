import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typescript: {
    // typecheck runs as its own gate (bun run typecheck); build should not duplicate it
    ignoreBuildErrors: false,
  },
};

export default nextConfig;
