import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@alg/core", "@alg/db", "@alg/odds"],
};

export default nextConfig;
