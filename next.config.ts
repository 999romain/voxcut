import type { NextConfig } from "next";

const isStandaloneBuild = process.env.VOXCUT_STANDALONE === "1";

const nextConfig: NextConfig = {
  ...(isStandaloneBuild
    ? {
        output: "standalone",
        distDir: ".next-desktop",
        outputFileTracingExcludes: {
          "*": [
            "./data/**",
            "./dist/**",
            "./desktop-dist/**",
            "./docs/**",
            "./build/**",
            "./electron/**",
            "./node_modules/electron/**",
            "./node_modules/electron-builder/**",
          ],
        },
      }
    : {}),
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
