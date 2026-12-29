import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm, stat, statfs } from "node:fs/promises";
import { get } from "node:https";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { modelFile } from "../../shared/qwen.ts";
import { UserError } from "./models.ts";

async function open(
  url: string,
  offset: number,
  signal: AbortSignal,
  redirects = 0,
): Promise<IncomingMessage> {
  if (redirects > 5 || new URL(url).protocol !== "https:")
    throw new UserError("无效的模型下载地址");
  const res = await new Promise<IncomingMessage>((resolve, reject) => {
    const req = get(
      url,
      {
        signal,
        headers: {
          Range: "bytes=" + offset + "-",
          "Accept-Encoding": "identity",
          "User-Agent": "HAgentLocal/0.3",
        },
      },
      resolve,
    );
    req.setTimeout(45000, () => req.destroy(Error("timeout")));
    req.on("error", reject);
  });
  if (
    [301, 302, 303, 307, 308].includes(res.statusCode!) &&
    res.headers.location
  ) {
    res.destroy();
    return open(
      new URL(res.headers.location, url).href,
      offset,
      signal,
      redirects + 1,
    );
  }
  return res;
}
async function size(file: string) {
  try {
    return (await stat(file)).size;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw err;
  }
}
let writing = false;
export async function modelAsset(
  dir: string,
  download: boolean,
  signal: AbortSignal,
  progress: (bytes: number) => void,
  spec = modelFile,
  request = open,
) {
  const target = join(dir, spec.name),
    part = target + ".part";
  const ready = (await size(target)) === spec.bytes;
  let bytes = ready ? spec.bytes : await size(part);
  if (ready || !download) return { ready, bytes, path: target };
  if (writing) throw new UserError("模型正在下载");
  writing = true;
  try {
    if (bytes > spec.bytes) {
      await rm(part);
      bytes = 0;
    }
    const disk = await statfs(dir);
    if (disk.bavail * disk.bsize < spec.bytes - bytes + 256 * 1024 * 1024)
      throw new UserError("存储空间不足，请预留至少 2.8 GB");
    if (bytes < spec.bytes) {
      const res = await request(spec.url, bytes, signal);
      if (
        !(res.statusCode === 200 && bytes === 0) &&
        !(
          res.statusCode === 206 &&
          res.headers["content-range"] ===
            "bytes " + bytes + "-" + (spec.bytes - 1) + "/" + spec.bytes
        )
      ) {
        res.destroy();
        throw new UserError("下载源暂不可用，已保留进度，请稍后继续");
      }
      let last = 0;
      await pipeline(
        res,
        async function* (source) {
          for await (const buf of source) {
            bytes += buf.length;
            if (bytes > spec.bytes) throw new UserError("下载内容大小异常");
            yield buf;
            if (Date.now() - last > 350) {
              progress(bytes);
              last = Date.now();
            }
          }
        },
        createWriteStream(part, { flags: "a", mode: 0o600 }),
        { signal },
      );
      if (bytes !== spec.bytes) throw new UserError("下载中断，可继续下载");
    }
    progress(bytes);
    const hash = createHash("sha256");
    for await (const buf of createReadStream(part, {
      signal,
      highWaterMark: 1024 * 1024,
    }))
      hash.update(buf);
    if (hash.digest("hex") !== spec.sha256) {
      await rm(part);
      throw new UserError("模型校验失败，请重新下载");
    }
    signal.throwIfAborted();
    await rename(part, target);
    return { ready: true, bytes, path: target };
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError("下载中断，请检查网络或剩余空间后继续");
  } finally {
    writing = false;
  }
}
