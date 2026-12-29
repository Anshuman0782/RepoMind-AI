import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A second dev server (e.g. a preview on another port) must not share the
  // build folder with the main one, or each deletes the other's files.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
