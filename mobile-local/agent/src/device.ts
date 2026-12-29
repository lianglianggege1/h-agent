import { z } from "zod";
import { readFile } from "node:fs/promises";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import type { PhoneName } from "../../shared/phone.ts";
const short = z.string().trim().min(1).max(100);
const note = z.string().trim().max(400).optional();
const time = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
  .describe("本地时间 YYYY-MM-DDTHH:mm，不带时区");
export const deviceSchema = {
  calendar_create: z.object({
    title: short,
    start: time,
    end: time,
    place: short.optional(),
    note,
  }),
  calendar_search: z.object({
    start: time,
    end: time,
    query: short.optional(),
  }),
  contacts_search: z.object({ query: short }),
  location_current: z.object({}),
  reminder_create: z.object({ title: short, at: time, note }),
  weather_query: z.object({
    city: short.optional().describe("省略时请求本机定位"),
    days: z.number().int().min(1).max(7).optional(),
  }),
  map_search: z.object({ query: short }),
  map_navigate: z.object({
    destination: short,
    travel: z.enum(["drive", "walk", "transit"]).optional(),
  }),
  clipboard_read: z.object({}),
  photo_search: z.object({
    start: time.optional(),
    end: time.optional(),
    kind: z.enum(["all", "screenshots", "favorites"]).optional(),
  }),
  notification_send: z.object({
    title: short,
    note,
    at: time.optional().describe("省略则立即发送"),
  }),
  open_app: z.object({
    url: z
      .string()
      .max(1200)
      .describe("HTTPS 链接，或应用名 maps/calendar/music/photos"),
  }),
  qr_scan: z.object({}),
  shortcut_run: z.object({ name: short }),
} satisfies Record<PhoneName, z.ZodObject>;
// Separate internal RPC. The LLM has no file path argument for qr_scan.
export async function decodeQR(raw: unknown) {
  const path = z.string().endsWith(".png").parse(raw);
  const png = PNG.sync.read(await readFile(path));
  const code = jsQR.default(
    new Uint8ClampedArray(png.data),
    png.width,
    png.height,
  );
  return code?.data.slice(0, 1800) ?? "";
}
