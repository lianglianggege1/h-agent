import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { execFileSync } from "node:child_process";
const env = parseEnv(
  readFileSync(new URL("../../.env", import.meta.url), "utf8"),
);
const secrets = [
  "API_KEY",
  "TYPESAFE_API_KEY",
  "MODELBEST_API_KEY",
  "MINIMAX_API_KEY",
  "IMAGE_API_KEY",
]
  .map((k) => env[k])
  .filter(Boolean);
const file = process.argv[2];
if (!file) throw Error("指定 .app 或 .apk 路径");
const apk = file.endsWith(".apk");
function walk(root) {
  return readdirSync(root).flatMap((path) => {
    const entry = join(root, path);
    return statSync(entry).isDirectory() ? walk(entry) : [entry];
  });
}
const paths = apk
  ? execFileSync("unzip", ["-Z1", file], { encoding: "utf8" })
      .trim()
      .split("\n")
  : walk(file);
const entry = apk ? "assets/runtime.cjs" : join(file, "runtime.cjs");
const engine = apk
  ? "lib/arm64-v8a/libnode.so"
  : join(file, "Frameworks/NodeMobile.framework/NodeMobile");
if (!paths.includes(engine) || !paths.includes(entry))
  throw Error("Node 未装入应用");
function inspect(bytes) {
  if (
    secrets.some(
      (secret) =>
        bytes.includes(secret) ||
        bytes.includes(Buffer.from(secret, "utf16le")),
    )
  )
    throw Error("安装包存在明文密钥");
}
if (apk)
  inspect(
    execFileSync("unzip", ["-p", file], { maxBuffer: 512 * 1024 * 1024 }),
  );
else for (const path of paths) inspect(readFileSync(path));
const bundled = apk
  ? execFileSync("unzip", ["-p", file, entry], { maxBuffer: 8 * 1024 * 1024 })
  : readFileSync(entry);
if (
  !bundled.equals(readFileSync("modules/agent-runtime/ios/vendor/runtime.cjs"))
)
  throw Error("Node 脚本需要重新打包");
console.log("Node 资源校验通过，未发现本地配置中的明文密钥。");
