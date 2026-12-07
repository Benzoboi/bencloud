import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Minimal, self-contained production build for the Docker image (14. fejezet - konténerizáció)
  output: "standalone",
};

export default nextConfig;
