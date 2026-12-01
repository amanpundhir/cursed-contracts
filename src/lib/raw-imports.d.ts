// Type for `import text from "./file.txt?raw"`.
// Turbopack (rule in next.config.ts) and Vite/Vitest (built in) both return the file as a string.
declare module "*.txt?raw" {
  const text: string;
  export default text;
}
