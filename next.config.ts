import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["three"],
  // A stray lockfile in a parent folder confuses workspace-root detection.
  turbopack: { root: process.cwd() },
  // Game assets carry a version in their filename (bike.v2.glb), so production can cache them
  // for good. Development keeps the default so a re-exported file shows up on reload.
  async headers() {
    if (process.env.NODE_ENV !== "production") return [];
    return [
      {
        source: "/assets/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
