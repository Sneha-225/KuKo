// Runs KuKo on this Mac only, for testing: http://localhost:3000
import http from "node:http";
import { readFile } from "node:fs/promises";
import { POST as chat } from "./api/chat.js";
import { POST as listen } from "./api/listen.js";
import { POST as ears } from "./api/ears.js";

const api = { "/api/chat": chat, "/api/listen": listen, "/api/ears": ears };

process.loadEnvFile(new URL(".env.local", import.meta.url));

http.createServer(async (req, res) => {
  if (req.method === "POST" && api[req.url]) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const result = await api[req.url](new Request("http://localhost" + req.url, { method: "POST", body: Buffer.concat(chunks) }));
    res.writeHead(result.status, { "Content-Type": "application/json" });
    return res.end(await result.text());
  }
  if (req.method === "GET" && req.url.split("?")[0] === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(await readFile(new URL("index.html", import.meta.url)));
  }
  if (req.method === "GET" && ["/kuko.js", "/chats.js", "/voice.js"].includes(req.url.split("?")[0])) {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(await readFile(new URL("." + req.url.split("?")[0], import.meta.url)));
  }
  res.writeHead(404).end();
}).listen(3000, "127.0.0.1", () => console.log("KuKo is running at http://localhost:3000"));
