import { build } from "esbuild";

await build({
  entryPoints: ["scripts/import-sqlite.ts"],
  outfile: ".output/scripts/import-sqlite.mjs",
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  external: ["pg-native"],
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
