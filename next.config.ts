import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "playwright",
    "playwright-core",
    "@remotion/bundler",
    "@remotion/renderer",
    "@remotion/install-whisper-cpp",
    "esbuild",
  ],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
