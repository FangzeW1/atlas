import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // PDF.js resolves its worker relative to the installed package at runtime.
  serverExternalPackages: ["pdfjs-dist"],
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
