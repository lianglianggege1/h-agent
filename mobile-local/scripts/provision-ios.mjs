// The running app generates a fresh public key. Only ciphertext crosses USB.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { parseEnv } from "node:util";
import { publicEncrypt } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
const device = process.argv[2] || "iPhone";
const folder = mkdtempSync(join(tmpdir(), "h-local-"));
const transfer = (direction, source, dest) =>
  execFileSync(
    "xcrun",
    [
      "devicectl",
      "device",
      "copy",
      direction,
      "--device",
      device,
      "--domain-type",
      "appDataContainer",
      "--domain-identifier",
      "com.hagent.local.ios",
      "--source",
      source,
      "--destination",
      dest,
      "--timeout",
      "25",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
try {
  const config = parseEnv(
    readFileSync(new URL("../../.env", import.meta.url), "utf8"),
  );
  const file = join(folder, "public.pem");
  transfer("from", "Documents/device-public.pem", file);
  const key = readFileSync(file);
  const data = {};
  for (const [name, field] of Object.entries({
    chat: "API_KEY",
    decision: "TYPESAFE_API_KEY",
    ocr: "MODELBEST_API_KEY",
  })) {
    if (!config[field]) throw Error("缺少 " + field);
    data[name] = publicEncrypt(
      { key, oaepHash: "sha256" },
      Buffer.from(config[field]),
    ).toString("base64");
  }
  const out = join(folder, "model-sealed.json");
  writeFileSync(out, JSON.stringify(data), { mode: 0o600 });
  transfer("to", out, "Documents/model-sealed.json");
  console.log("已传送加密配置，应用会自动导入");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
