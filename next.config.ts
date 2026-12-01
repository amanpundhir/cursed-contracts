import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
      // `import text from "./file.txt?raw"` returns the file contents as a string.
      // Used to bundle the sample contracts (see src/lib/samples.ts).
      "*.txt": { condition: { query: "?raw" }, type: "text" },
    },
  },
};

export default nextConfig;
