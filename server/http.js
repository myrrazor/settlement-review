import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { sampleCsv } from "./csv.js";
import { DeskError } from "./store.js";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};
async function jsonBody(req, bodyLimit = 2048) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json")
    throw new DeskError(415, "Send application/json.");
  if (Number(req.headers["content-length"]) > bodyLimit) {
    req.resume();
    throw new DeskError(413, "Request body too large.");
  }
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > bodyLimit) throw new DeskError(413, "Request body too large.");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error();
    return data;
  } catch {
    throw new DeskError(400, "Expected a JSON object.");
  }
}
export function createApp(store, distDir) {
  return createServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify(data));
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    try {
      const localPort = req.socket.localPort;
      const allowed = ["127.0.0.1", "localhost", "[::1]"].map((host) =>
        localPort === 80 ? host : host + ":" + localPort,
      );
      const host = req.headers.host;
      if (!allowed.includes(host))
        throw new DeskError(403, "This desk accepts local requests only.");
      const origin = "http://" + host;
      if (req.headers.origin && req.headers.origin !== origin)
        throw new DeskError(403, "Unexpected request origin.");
      if (
        req.headers["sec-fetch-site"] === "cross-site" &&
        req.method !== "GET"
      )
        throw new DeskError(403, "Cross-site changes are disabled.");
      const path = new URL(req.url, origin).pathname;
      if (req.method === "GET" && path === "/api/desk")
        return json(200, store.getDesk());
      if (req.method === "GET" && path === "/api/health")
        return json(200, { status: "ok", mode: "synthetic" });
      if (req.method === "GET" && path === "/api/imports/sample.csv") {
        res.writeHead(200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="sample-settlement.csv"',
        });
        return res.end(sampleCsv);
      }
      if (req.method === "POST") {
        if (
          path === "/api/imports/preview" ||
          path === "/api/imports/confirm"
        ) {
          const isConfirm = path.endsWith("/confirm");
          const data = await jsonBody(
            req,
            store.uploadMode === "local" ? 136 * 1024 : 2048,
          );
          const keys = [
            "csv",
            "sample",
            ...(isConfirm ? ["previewToken"] : []),
          ];
          if (Object.keys(data).some((key) => !keys.includes(key)))
            throw new DeskError(400, "Unexpected import fields.");
          return json(
            200,
            isConfirm ? store.confirmCsv(data) : store.previewCsv(data),
          );
        }
        const batch = path.match(
          /^\/api\/batches\/(SET-[0-9]{4}-[A-Z])\/import$/,
        );
        const review = path.match(/^\/api\/cases\/(RN-\d{4})\/review$/);
        if (!batch && !review) throw new DeskError(404, "Route not found.");
        const data = await jsonBody(req);
        if (batch && Object.keys(data).length === 0)
          return json(200, store.importFile(batch[1]));
        if (
          review &&
          Object.keys(data).every((key) =>
            ["action", "version"].includes(key),
          ) &&
          typeof data.action === "string"
        )
          return json(200, store.review(review[1], data.action, data.version));
        throw new DeskError(400, "Unexpected or missing request fields.");
      }
      if (req.method !== "GET" || path.startsWith("/api/"))
        throw new DeskError(404, "Route not found.");
      const base = resolve(distDir);
      const file = resolve(
        base,
        "." + (path === "/" ? "/index.html" : decodeURIComponent(path)),
      );
      if (!file.startsWith(base + sep) || !mime[extname(file)])
        throw new DeskError(404, "File not found.");
      let body;
      try {
        body = await readFile(file);
      } catch {
        throw new DeskError(
          404,
          "File not found. Run npm run build before starting.",
        );
      }
      res.writeHead(200, { "Content-Type": mime[extname(file)] });
      res.end(body);
    } catch (error) {
      if (!(error instanceof DeskError))
        console.error("Desk request failed", error);
      json(error instanceof DeskError ? error.status : 500, {
        error: error instanceof DeskError ? error.message : "Request failed.",
      });
    }
  });
}
