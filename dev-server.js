// Runs KuKo on this Mac only, for testing: http://localhost:3000
import http from "node:http";
import { readFile } from "node:fs/promises";
import { POST } from "./api/chat.js";

process.loadEnvFile(new URL(".env.local", import.meta.url));

http.createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/chat") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const result = await POST(new Request("http://localhost/api/chat", { method: "POST", body: Buffer.concat(chunks) }));
    res.writeHead(result.status, { "Content-Type": "application/json" });
    return res.end(await result.text());
  }
  if (req.method === "GET" && req.url.split("?")[0] === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(await readFile(new URL("index.html", import.meta.url)));
  }
  res.writeHead(404).end();
}).listen(3000, "127.0.0.1", () => console.log("KuKo is running at http://localhost:3000"));
