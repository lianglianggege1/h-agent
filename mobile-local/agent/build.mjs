import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
const {
  outputFiles: [bundle],
} = await build({
  entryPoints: ["src/main.ts"],
  platform: "node",
  target: "node24",
  bundle: true,
  format: "cjs",
  minify: true,
  legalComments: "inline",
  write: false,
});
for (const dir of ["ios/vendor", "android/vendor/assets"]) {
  const dest = "../modules/agent-runtime/" + dir;
  await mkdir(dest, { recursive: true });
  await writeFile(dest + "/runtime.cjs", bundle.contents);
}
