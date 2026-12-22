// Test-only preload. Redirect HTTPS requests in the child to a throwaway
// loopback server; this file is never bundled in the application.
const http = require("node:http");
const https = require("node:https");
const server = http.createServer((req, res) => {
  let data = "";
  req.on("data", (v) => (data += v));
  req.on("end", () => {
    if (
      req.headers.authorization !== "Bearer fixture" ||
      !data.includes("MiniMax-M4")
    ) {
      res.writeHead(401);
      return res.end();
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (data.includes("roundtrip") && !data.includes('"type":"tool_result"')) {
      res.write(
        'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","name":"write_file","id":"one","input":{"path":"测试.md","content":"本地响应"}}}\n\n',
      );
      return res.end('data: {"type":"message_stop"}\n\n');
    }
    if (data.includes("roundtrip") && !data.includes("phone-ok"))
      return res.end('data: {"type":"error"}\n\n');
    res.write(
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"本地响应"}}\n\n',
    );
    res.end('data: {"type":"message_stop"}\n\n');
  });
});
server.listen(0, "127.0.0.1");
https.request = (_url, options, cb) =>
  http.request(
    { host: "127.0.0.1", port: server.address().port, ...options },
    cb,
  );
