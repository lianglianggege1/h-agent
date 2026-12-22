import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { PNG } from "pngjs";
import { z } from "zod";
import { request, UserError, type Emit } from "./models.ts";
const box = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export const input = z.object({
  path: z.string().endsWith(".png"),
  key: z.string(),
  job: z
    .string()
    .regex(/^[\w-]{1,160}$/)
    .optional(),
  crop: box.optional(),
});
const base = "https://api.modelbest.cn/v1";
const layout = z.object({
  image_width: z.number().positive(),
  image_height: z.number().positive(),
  rotation: z.object({ applied: z.boolean() }).optional(),
  blocks: z
    .array(
      z.object({
        content: z.string().optional().default(""),
        label: z.string().default("text"),
        status: z.string().optional(),
        bbox: box.optional(),
        regions: z.array(box).optional(),
      }),
    )
    .max(500),
});
function crop(png: PNG, region: z.infer<typeof box>) {
  const [x, y, r, b] = region;
  if (x < 0 || y < 0 || r > png.width || b > png.height || x >= r || y >= b)
    throw new UserError("识别区域无效");
  const out = new PNG({ width: r - x, height: b - y });
  PNG.bitblt(png, out, x, y, r - x, b - y, 0, 0);
  return out;
}
export function parseLayout(raw: unknown, png: PNG) {
  const page = layout.parse(raw);
  if (
    page.rotation?.applied ||
    Math.abs(page.image_width / page.image_height - png.width / png.height) >
      0.02
  )
    throw new UserError("页面方向或比例不符，请手动检查");
  return page.blocks
    .filter(
      (b) =>
        b.content.trim() || !["image", "figure", "picture"].includes(b.label),
    )
    .map((b) => {
      const regions = b.regions?.length ? b.regions : b.bbox ? [b.bbox] : [];
      const region = regions.length
        ? box.parse([
            Math.floor(
              (Math.min(...regions.map((r) => r[0])) * png.width) /
                page.image_width,
            ),
            Math.floor(
              (Math.min(...regions.map((r) => r[1])) * png.height) /
                page.image_height,
            ),
            Math.ceil(
              (Math.max(...regions.map((r) => r[2])) * png.width) /
                page.image_width,
            ),
            Math.ceil(
              (Math.max(...regions.map((r) => r[3])) * png.height) /
                page.image_height,
            ),
          ])
        : undefined;
      return {
        text: b.content,
        region,
        category: b.label.includes("table")
          ? "table"
          : b.label.includes("formula")
            ? "formula"
            : "text",
        ok: b.status === "ok",
      };
    });
}
async function verify(
  key: string,
  png: PNG,
  category: string,
  text: string,
  signal: AbortSignal,
) {
  const data =
    "data:image/png;base64," + PNG.sync.write(png).toString("base64");
  const result = await request(
    "OCR 复核",
    base + "/chat/completions",
    key,
    signal,
    {
      model: "MiniCPM-OCR-Jev",
      stream: false,
      messages: [
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: data } },
            { type: "text", text },
          ],
        },
      ],
      minicpm_ocr_jev: { mode: "score", category },
    },
  );
  const parsed = JSON.parse((await result.json()).choices[0].message.content);
  const score = parsed.results?.[0];
  return parsed.results?.length === 1 &&
    String(score.case_id) === "0" &&
    score.verdict === "scored"
    ? z.number().min(0).max(1).parse(score.prob_yes)
    : null;
}
// Sample the page at a four-pixel stride to catch dark content outside OCR regions.
export function possibleOmission(
  png: PNG,
  blocks: ReturnType<typeof parseLayout>,
) {
  const stride = 4,
    w = Math.ceil(png.width / stride);
  const covered = new Uint8Array(w * Math.ceil(png.height / stride));
  for (const block of blocks) {
    if (!block.region) continue;
    const [left, top, right, bottom] = block.region;
    for (
      let y = Math.max(0, Math.floor((top - 3) / stride));
      y <= Math.min((png.height - 1) / stride, (bottom + 3) / stride);
      y++
    ) {
      covered.fill(
        1,
        y * w + Math.max(0, Math.floor((left - 3) / stride)),
        y * w + Math.min(w, Math.ceil((right + 4) / stride)),
      );
    }
  }
  let missed = 0,
    dark = 0;
  for (let y = 0; y < png.height; y += stride)
    for (let x = 0; x < png.width; x += stride) {
      const i = 4 * (y * png.width + x);
      if (
        png.data[i + 3] < 128 ||
        png.data[i] + png.data[i + 1] + png.data[i + 2] > 300
      )
        continue;
      dark++;
      if (!covered[(y / stride) * w + x / stride]) missed++;
    }
  return missed > Math.max(10, dark * 0.03);
}
export async function ocr(
  args: z.infer<typeof input>,
  emit: Emit,
  signal: AbortSignal,
) {
  const bytes = await readFile(args.path);
  if (bytes.length > 20_000_000)
    throw new UserError("单页图片过大，请压缩后重试");
  const image = PNG.sync.read(bytes);
  const png = args.crop ? crop(image, args.crop) : image;
  let job = args.job;
  if (!job) {
    const body = new FormData();
    body.set(
      "file",
      new Blob([new Uint8Array(args.crop ? PNG.sync.write(png) : bytes)], {
        type: "image/png",
      }),
      "page.png",
    );
    const file = await (
      await request("文档上传", base + "/files", args.key, signal, body)
    ).json();
    const file_id = z
      .string()
      .min(1)
      .parse(file.id || file.file_id);
    const response = await request(
      "OCR",
      base + "/document-parse/jobs",
      args.key,
      signal,
      {
        file_id,
        model: "MiniCPM-OCR-1.0",
        upright: false,
        recognize_seal: true,
      },
      60000,
      { "Idempotency-Key": crypto.randomUUID() },
    );
    job = z
      .string()
      .regex(/^[\w-]{1,160}$/)
      .parse((await response.json()).id);
    emit({ type: "job", job });
  }
  for (let i = 0; i < 90; i++) {
    await delay(1500, undefined, { signal });
    const value = await (
      await request(
        "OCR",
        base + "/document-parse/jobs/" + job,
        args.key,
        signal,
      )
    ).json();
    if (["Pending", "Queued", "Running", "Processing"].includes(value.status))
      continue;
    if (value.status !== "Success" || value.pages?.length !== 1)
      throw new UserError("识别失败，未返回完整页面");
    const blocks = parseLayout(value.pages[0].ocr, png);
    if (!blocks.length) throw new UserError("没有识别到文字");
    const results = [];
    for (const [idx, block] of blocks.entries()) {
      signal.throwIfAborted();
      emit({
        type: "step",
        label: "质量复核 " + (idx + 1) + " / " + blocks.length,
      });
      let score = null;
      if (block.ok && block.region && block.text.trim() && idx < 30) {
        try {
          score = await verify(
            args.key,
            crop(png, block.region),
            block.category,
            block.text,
            signal,
          );
        } catch {
          signal.throwIfAborted();
        }
      }
      results.push({
        text: block.text,
        region: args.crop ?? block.region,
        score,
        approved: score !== null && score >= 0.9,
      });
    }
    if (possibleOmission(png, blocks)) {
      // Ask for a visual check without duplicating the full text in the knowledge base.
      for (const item of results) {
        item.approved = false;
        item.score = null;
      }
      return { blocks: results, omission: true };
    }
    return { blocks: results };
  }
  throw new UserError("识别仍在进行，请稍后续查");
}
