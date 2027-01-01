import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "artifacts/**", "test-results/**", "playwright-report/**", "next-env.d.ts", "player-origin/public/data/**", "player-origin/public/sameboy/sameboy.js", "player-origin/public/sameboy/sameboy-runtime.mjs", "player-sameboy-preview/public/sameboy/sameboy.js", "player-sameboy-production/public/sameboy/sameboy.js", "third_party/**"]),
]);

export default eslintConfig;
