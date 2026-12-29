import https from "node:https";
import { Readable } from "node:stream";

// fetch() uses a WebAssembly HTTP parser that is unavailable on some JIT-less
// builds. Use Node's native HTTP parser instead. Never follow credentialed redirects.
export const transport = {
  async send(
    url: string,
    options: {
      headers: Record<string, string>;
      signal: AbortSignal;
      body?: string | FormData;
    },
  ): Promise<Response> {
    const { body, signal } = options;
    const headers = { ...options.headers };
    let payload: Buffer | undefined;
    if (body instanceof FormData) {
      const multipart = new Response(body);
      headers["Content-Type"] = multipart.headers.get("content-type")!;
      payload = Buffer.from(await multipart.arrayBuffer());
    } else if (body !== undefined) {
      payload = Buffer.from(body);
    }
    if (payload) headers["Content-Length"] = String(payload.length);
    return new Promise<Response>((resolve, reject) => {
      const req = https.request(
        url,
        { method: payload ? "POST" : "GET", headers, signal },
        (res) => {
          const status = res.statusCode ?? 500;
          if (
            status >= 400 &&
            status <= 599 &&
            url === "https://api.typesafe.ai/v1/systemone"
          ) {
            resolve(
              new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, {
                status,
                headers: {
                  "content-type": res.headers["content-type"] ?? "",
                  "cf-mitigated": String(res.headers["cf-mitigated"] ?? ""),
                },
              }),
            );
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            resolve(
              new Response(null, {
                status: status >= 200 && status <= 599 ? status : 502,
              }),
            );
            return;
          }
          resolve(
            new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, {
              status,
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  },
};
