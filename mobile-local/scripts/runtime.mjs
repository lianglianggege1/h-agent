import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { resolve } from "node:path";
const run = (bin, args) => execFileSync(bin, args, { stdio: "inherit" });
const sha = (file) =>
  existsSync(file) &&
  createHash("sha256").update(readFileSync(file)).digest("hex");
mkdirSync("vendor", { recursive: true });
const platforms = {
  ios: [
    "917314334",
    "79360cec946a2b1f5428da99ed184f21160260b73238a7ec8603a8d79e196341",
    "NodeMobile.xcframework/*",
  ],
  android: [
    "917314332",
    "8d563b4b51c3308a5ae97553294c890725b0bd71d7a2d24a2ba77d74115dbbc7",
    "bin/*",
  ],
};
for (const [os, [id, checksum, pattern]] of Object.entries(platforms)) {
  if (process.argv[2] && process.argv[2] !== os) continue;
  const archive = "vendor/verified-" + os + ".zip";
  const out = resolve("modules/agent-runtime", os, "vendor");
  if (sha(archive) !== checksum) {
    run("curl", [
      "--fail",
      "--location",
      "--silent",
      "--show-error",
      "--retry",
      "2",
      "--max-time",
      "900",
      "-H",
      "Accept: application/octet-stream",
      "https://api.github.com/repos/digidem/nodejs-mobile/releases/assets/" +
        id,
      "-o",
      archive + ".tmp",
    ]);
    if (sha(archive + ".tmp") !== checksum)
      throw Error("NodeMobile 校验失败 " + os);
    renameSync(archive + ".tmp", archive);
  }
  mkdirSync(out, { recursive: true });
  run("unzip", ["-quo", archive, pattern, "-d", out]);
}
run("npm", ["--prefix", "agent", "run", "build"]);
