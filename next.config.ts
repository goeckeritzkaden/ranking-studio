import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / heavy server modules stay out of the bundle.
  serverExternalPackages: ["better-sqlite3", "@remotion/renderer", "@remotion/bundler"],
  devIndicators: false,
};

export default nextConfig;
