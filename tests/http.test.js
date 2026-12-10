import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { get as httpGet } from "node:http";
import { openStore } from "../server/store.js";
import { createApp } from "../server/http.js";

async function app(t) {
  const store = openStore();
  const server = createApp(store, "dist");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
  });
  return "http://127.0.0.1:" + server.address().port;
}
const post = (payload, headers = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(payload),
});
test("HTTP desk read, review and stale write responses", async (t) => {
  const url = await app(t);
  const desk = await (await fetch(url + "/api/desk")).json();
  const route = url + "/api/cases/" + desk.cases[0].id + "/review";
  const action = post({ action: "request_evidence", version: 1 });
  const first = await fetch(route, action);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).version, 2);
  const stale = await fetch(route, action);
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /changed/);
});
test("simultaneous file submissions commit once and return one receipt", async (t) => {
  const url = await app(t);
  const outcomes = await Promise.all(
    [1, 2, 3].map(async () =>
      (await fetch(url + "/api/batches/SET-1117-B/import", post({}))).json(),
    ),
  );
  assert.equal(outcomes.filter((x) => !x.replayed).length, 1);
  assert.ok(outcomes.every((x) => x.batch.inserted === 2));
  assert.equal(
    (await (await fetch(url + "/api/desk")).json()).batches.length,
    2,
  );
});
test("write boundary rejects unexpected origins, fields, media types and oversized bodies", async (t) => {
  const url = await app(t);
  const path = url + "/api/batches/SET-1117-B/import";
  const checks = [
    [post({}, { Origin: "http://unrelated.test" }), 403],
    [post({}, { "Sec-Fetch-Site": "cross-site" }), 403],
    [post({}, { "Content-Type": "text/plain" }), 415],
    [post({ account: "irrelevant" }), 400],
    [post({ word: "a".repeat(3000) }), 413],
    [
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "null",
      },
      400,
    ],
  ];
  for (const [request, want] of checks)
    assert.equal((await fetch(path, request)).status, want);
  assert.equal(
    (await (await fetch(url + "/api/desk")).json()).batches.length,
    1,
  );
});
test("local hosts, security headers and public file scope are enforced", async (t) => {
  const url = await app(t);
  const probe = await fetch(url + "/api/health");
  assert.equal(probe.status, 200);
  assert.match(
    probe.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  const status = await new Promise((resolve, reject) => {
    httpGet(url + "/api/health", { headers: { Host: "other.test" } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject);
  });
  assert.equal(status, 403);
  assert.equal((await fetch(url + "/server/fixtures.js")).status, 404);
  assert.equal((await fetch(url + "/data/desk.sqlite")).status, 404);
  assert.equal((await fetch(url + "/api/unknown")).status, 404);
});
