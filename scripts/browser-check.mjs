import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createApp } from "../server/http.js";
import { openStore } from "../server/store.js";
import { sampleCsv } from "../server/csv.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const capture = process.argv.includes("--capture");
const output = join(root, "docs", "screenshots");
const temp = mkdtempSync(join(tmpdir(), "settlement-review-browser-"));
// Fix the fixture-day review and import times so the shared screenshots are reproducible.
let simulatedTime = Date.parse("2026-11-17T02:15:00Z");
const fixtureClock = () => {
  const stamp = new Date(simulatedTime).toISOString();
  simulatedTime += 80 * 60 * 1000;
  return stamp;
};
const ledgerPath = join(temp, "browser.sqlite");
let store = openStore(ledgerPath, fixtureClock);
let server = createApp(store, join(root, "dist"));
let mountedTarget = server;
let sampleStore;
const prefix = "/demos/settlements/";
const mounted = createServer((req, res) => {
  if (!req.url.startsWith(prefix)) {
    res.writeHead(404);
    res.end();
    return;
  }
  req.url = "/" + req.url.slice(prefix.length);
  mountedTarget.emit("request", req, res);
});
let browser;
try {
  if (!existsSync(join(root, "dist", "index.html")))
    throw new Error("Run npm run build first.");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const executable =
    process.env.CHROMIUM_PATH ||
    ["/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync);
  browser = await chromium.launch({
    executablePath: executable,
    headless: true,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(temp, "config"),
      XDG_CACHE_HOME: join(temp, "cache"),
    },
  });
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const rejectedImport =
      msg.location().url.includes("/api/imports/") &&
      /status of (409|422)/.test(msg.text());
    if (!rejectedImport) errors.push(msg.text());
  });
  const url = "http://127.0.0.1:" + server.address().port;
  await page.goto(url);
  await page.getByRole("heading", { name: "Payment exceptions" }).waitFor();
  await page.getByRole("heading", { name: "RN-1042" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator(".qrow").count(), 5);
  assert.ok(
    await page
      .locator(".compare")
      .getByText("CRD 1,240.00", { exact: true })
      .isVisible(),
  );
  async function photo(name) {
    if (capture) {
      mkdirSync(output, { recursive: true });
      await page.screenshot({
        path: resolve(output, name + ".png"),
        fullPage: true,
      });
    }
  }
  await photo("01-workspace");
  assert.ok(
    await page.locator(".source-records").getByText("SE-1042A").isVisible(),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await photo("03-mobile");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByLabel("Search exception queue").fill("not-found");
  await page.getByText("No matching cases").waitFor();
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.getByRole("button", { name: /RN-1053/ }).click();
  await page.getByRole("button", { name: "Wait for evidence" }).click();
  await page.locator(".state.waiting").waitFor();
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  await page
    .getByText("Marked as awaiting evidence", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Customer update" }).click();
  await page.getByText(/We are waiting for confirmation/).waitFor();
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: url,
  });
  await page.getByRole("button", { name: "Copy update" }).click();
  await page.getByRole("button", { name: "Copied" }).waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    await page.locator(".customer-text").textContent(),
  );
  await page.getByRole("button", { name: "Import file" }).click();
  await page.getByText(/Imported 2 new records/).waitFor();
  await page.getByLabel("Search exception queue").fill("RN-1042");
  await page.getByRole("button", { name: "Show 2 changed cases" }).click();
  assert.equal(await page.locator(".qrow").count(), 2);
  await page.getByRole("button", { name: /RN-1053/ }).click();
  await page.getByRole("heading", { name: "RN-1053" }).waitFor();
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  await page
    .getByText("Marked as awaiting evidence", { exact: true })
    .waitFor();
  assert.equal(await page.locator(".timeline>div").count(), 3);
  await page.getByLabel("Dismiss notice").click();
  await photo("02-case-history");
  await page
    .getByRole("button", { name: "Import history", exact: true })
    .click();
  assert.equal(await page.locator(".history article").count(), 2);
  await page
    .locator(".history article")
    .filter({ hasText: "SET-1117-B" })
    .getByRole("button", { name: "Recheck file" })
    .click();
  await page
    .getByText("This file was already imported. The records are unchanged.")
    .waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Show 2 changed cases" }).waitFor();
  assert.equal(await page.locator(".qrow").count(), 5);
  mounted.listen(0, "127.0.0.1");
  await once(mounted, "listening");
  await page.goto("http://127.0.0.1:" + mounted.address().port + prefix);
  await page.getByRole("heading", { name: "RN-1042" }).waitFor();
  await page.getByRole("button", { name: "Show 2 changed cases" }).click();
  assert.equal(await page.locator(".qrow").count(), 2);
  assert.ok(
    await page
      .locator(".brand img")
      .evaluate((x) => x.complete && x.naturalWidth > 0),
  );
  const galleryBase = "http://127.0.0.1:" + mounted.address().port + prefix;
  async function chooseCsv(csv) {
    await page.getByLabel("Choose CSV file").setInputFiles({
      name: "operator-file.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
  }
  const operatorCsv = sampleCsv.replaceAll("CSV-CASH-1117", "CSV-LOCAL-1117");
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const download = await page.request.get(
    galleryBase + "api/imports/sample.csv",
  );
  assert.equal(
    download.headers()["content-disposition"],
    'attachment; filename="sample-settlement.csv"',
  );
  assert.equal(await download.text(), sampleCsv);
  const beforeReject = store.getDesk();
  await chooseCsv(operatorCsv.replace("PX-787210", "PX-UNKNOWN"));
  await page.getByText(/Line 3: No checkout/).waitFor();
  assert.deepEqual(store.getDesk(), beforeReject);
  await chooseCsv(operatorCsv);
  await page.getByRole("heading", { name: "Import preview" }).waitFor();
  assert.equal(
    await page
      .getByRole("table", { name: "Case changes" })
      .getByText("RN-1065")
      .count(),
    1,
  );
  assert.ok(
    await page
      .getByRole("table", { name: "Source records" })
      .getByText("CRD 609.19")
      .isVisible(),
  );
  await photo("04-csv-preview");
  // A second reviewer changes the case after this browser previews the file.
  const revision = beforeReject.cases.find(
    (row) => row.id === "RN-1065",
  ).version;
  const externalReview = await page.request.post(
    galleryBase + "api/cases/RN-1065/review",
    { data: { action: "request_evidence", version: revision } },
  );
  assert.equal(externalReview.status(), 200);
  await page.getByRole("button", { name: "Confirm import" }).click();
  await page
    .getByRole("alert")
    .getByText(/changed after preview/)
    .waitFor();
  assert.equal(store.getDesk().batches.length, 2);
  await page.getByRole("button", { name: "Preview again" }).click();
  await page.getByRole("button", { name: "Confirm import" }).click();
  let receipt = page
    .locator(".history article")
    .filter({ hasText: "CSV-LOCAL-1117" });
  await receipt.getByRole("button", { name: "View cases" }).click();
  await page.getByRole("heading", { name: "RN-1065" }).waitFor();
  assert.equal(await page.locator(".qrow").count(), 1);
  const saved = store.getDesk();
  const localPort = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  store.close();
  store = openStore(ledgerPath, fixtureClock);
  server = createApp(store, join(root, "dist"));
  mountedTarget = server;
  server.listen(localPort, "127.0.0.1");
  await once(server, "listening");
  await page.reload();
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  await chooseCsv(operatorCsv);
  await page.getByRole("button", { name: "View saved receipt" }).click();
  await page.getByRole("heading", { name: "Import history" }).waitFor();
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  await chooseCsv(operatorCsv.replace("60919", "60918"));
  await page
    .getByRole("alert")
    .getByText(/different file/)
    .waitFor();
  assert.deepEqual(store.getDesk(), saved);
  sampleStore = openStore(":memory:", fixtureClock, "sample");
  mountedTarget = createApp(sampleStore, join(root, "dist"));
  await page.reload();
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  assert.equal(await page.getByLabel("Choose CSV file").count(), 0);
  await page.getByRole("button", { name: "Preview sample" }).click();
  await page.getByRole("button", { name: "Confirm import" }).click();
  await page
    .locator(".history article")
    .filter({ hasText: "CSV-CASH-1117" })
    .waitFor();
  assert.equal(sampleStore.getDesk().batches.length, 2);
  assert.deepEqual(errors, []);
  console.log(
    "Browser workflows passed: case review, clipboard, mobile, local CSV preview and commit, concurrent review, restart, replay, conflicts and sample-only gallery import.",
  );
} finally {
  await browser?.close();
  if (mounted.listening) await new Promise((resolve) => mounted.close(resolve));
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  store.close();
  sampleStore?.close();
  rmSync(temp, { recursive: true, force: true });
}
