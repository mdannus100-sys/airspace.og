import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Our effects synchronise with external systems (fetch, matchMedia, WebGL probing, URL fragment,
      // sessionStorage hydration). Keep the React Compiler guidance visible without failing the build.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  {
    // React Three Fiber's render loop is imperative by design: cameras, materials, uniforms and instance
    // matrices are mutated every frame outside React rendering, which this compiler rule cannot model.
    files: ["src/components/experience/**"],
    rules: { "react-hooks/immutability": "off" },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
]);

export default eslintConfig;
