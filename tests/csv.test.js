import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../server/http.js";
import { openStore } from "../server/store.js";
import { sampleCsv, parseCsv } from "../server/csv.js";

const sample = { sample: true };
function storeFor(t, mode = "local") {
  const store = openStore(":memory:", undefined, mode);
  t.after(() => store.close());
  return store;
}
function dbFile(t) {
  const dir = mkdtempSync(join(tmpdir(), "settlement-csv-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "ledger.sqlite");
}
function confirm(store, input = sample) {
  const { previewToken } = store.previewCsv(input);
  return store.confirmCsv({ ...input, previewToken });
}
async function http(t, mode) {
  const store = storeFor(t, mode),
    srv = createApp(store, "dist");
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  t.after(() => new Promise((resolve) => srv.close(resolve)));
  const origin = "http://127.0.0.1:" + srv.address().port;
  return {
    store,
    origin,
    post: (operation, body) =>
      fetch(origin + "/api/imports/" + operation, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
  };
}

test("preview reads without writes and predicts the committed checkout changes", (t) => {
  const store = storeFor(t),
    before = store.getDesk(),
    p = store.previewCsv(sample);
  assert.deepEqual(store.getDesk(), before);
  assert.deepEqual([p.received, p.inserted, p.repeated], [2, 1, 1]);
  assert.deepEqual(
    p.records.map((r) => [r.id, r.action, r.amount]),
    [
      ["SE-CASH-1065", "Add", 60919],
      ["SE-1042A", "Repeat", 124000],
    ],
  );
  assert.deepEqual(p.changes, [
    { checkout: "RN-1065", before: "missing", after: "matched" },
  ]);
  const added = store.confirmCsv({ ...sample, previewToken: p.previewToken });
  assert.equal(added.replayed, false);
  const after = store.getDesk(),
    receipt = after.batches[0];
  assert.deepEqual(
    [after.flagged, receipt.source, receipt.digest, receipt.changedCases],
    [4, "csv", p.digest, ["RN-1065"]],
  );
  assert.equal(
    after.cases.find((c) => c.id === "RN-1065").audit[0].source,
    p.fileId,
  );
});
test("schema rejects invalid fields, amount, currency, mixed batch IDs and unknown references", (t) => {
  const store = storeFor(t),
    before = store.getDesk();
  const checks = [
    [sampleCsv.replace("amount_minor", "amount"), 1],
    [sampleCsv.replace("\n1,", "\n2,"), 2],
    [sampleCsv.replace("CSV-CASH-1117", "SET-1117-B"), 2],
    [sampleCsv.replace("60919", "609.19"), 2],
    [sampleCsv.replace("60919", "0"), 2],
    [sampleCsv.replace("60919", "-6"), 2],
    [sampleCsv.replace("60919", "999999999999"), 2],
    [sampleCsv.replace("Cash", "card"), 2],
    [sampleCsv.replace("CRD", "XXX"), 2],
    [sampleCsv.replace("PX-787509", "PX-UNKNOWN"), 2],
    [sampleCsv.replace(",Cash,", ",Card,"), 2],
    [sampleCsv.replace("SE-1042A", "=123"), 3],
    [sampleCsv.replace("1,CSV-CASH-1117,SE-1042A", "1,CSV-B,SE-1042A"), 3],
    [sampleCsv.replace("SE-CASH-1065", '"SE-CASH-1065'), 2],
    [sampleCsv.replace("SE-CASH-1065", "SE,CASH"), 2],
  ];
  for (const [csv, line] of checks) {
    assert.throws(
      () => store.previewCsv({ csv }),
      (error) =>
        error.status === 422 && error.message.includes("Line " + line + ":"),
    );
  }
  assert.deepEqual(store.getDesk(), before);
});
test("quoted scalar fields, UTF-8 BOM and CRLF preserve canonical file identity", (t) => {
  const store = storeFor(t);
  const formatted =
    "\uFEFF" +
    sampleCsv
      .split("\n")
      .map((line) =>
        line
          ? line
              .split(",")
              .map((x) => '"' + x + '"')
              .join(",")
          : "",
      )
      .join("\r\n");
  const p = store.previewCsv({ csv: formatted });
  assert.equal(p.digest, store.previewCsv(sample).digest);
  store.confirmCsv({ csv: formatted, previewToken: p.previewToken });
  const same = store.confirmCsv({ ...sample, previewToken: p.previewToken });
  assert.equal(same.replayed, true);
  assert.throws(
    () => store.previewCsv({ csv: sampleCsv.replace("60919", "60918") }),
    { status: 409 },
  );
});
test("identical in-file IDs count once and conflicting final rows reject the whole file", (t) => {
  const store = storeFor(t),
    before = store.getDesk();
  const row = sampleCsv.split("\n")[1];
  const repeat = store.previewCsv({ csv: sampleCsv + row + "\n" });
  assert.equal(repeat.inserted, 1);
  assert.equal(repeat.repeated, 2);
  for (const csv of [
    sampleCsv + row.replace("60919", "60918") + "\n",
    sampleCsv.replace("124000", "124001"),
  ]) {
    assert.throws(
      () => store.confirmCsv({ csv, previewToken: repeat.previewToken }),
      { status: 409 },
    );
    assert.deepEqual(store.getDesk(), before);
  }
});
test("reviewed records or changed input invalidate the prior preview before any writes", (t) => {
  const store = storeFor(t),
    p = store.previewCsv(sample);
  assert.throws(() => store.confirmCsv({ ...sample, previewToken: [] }), {
    status: 400,
  });
  assert.throws(
    () =>
      store.confirmCsv({
        csv: sampleCsv.replace("60919", "60918"),
        previewToken: p.previewToken,
      }),
    { status: 409 },
  );
  store.review("RN-1065", "request_evidence", 1);
  const before = store.getDesk();
  assert.throws(
    () => store.confirmCsv({ ...sample, previewToken: p.previewToken }),
    { status: 409 },
  );
  assert.deepEqual(store.getDesk(), before);
  assert.equal(confirm(store).replayed, false);
});
test("database failure while saving a receipt rolls back rows, assessments and audit", (t) => {
  const path = dbFile(t),
    store = openStore(path);
  t.after(() => store.close());
  const fault = new DatabaseSync(path);
  fault.exec(
    "CREATE TRIGGER fail_receipt BEFORE INSERT ON csv_manifest BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  fault.close();
  const before = store.getDesk();
  assert.throws(() => confirm(store), /test failure/);
  assert.deepEqual(store.getDesk(), before);
});
test("legacy database adds the manifest table on open and preserves a confirmed receipt on restart", (t) => {
  const path = dbFile(t);
  let store = openStore(path);
  store.review("RN-1042", "escalate", 1);
  const prior = store.getDesk();
  store.close();
  const legacy = new DatabaseSync(path);
  legacy.exec("DROP TABLE csv_manifest");
  legacy.close();
  store = openStore(path);
  assert.deepEqual(store.getDesk(), prior);
  const first = confirm(store);
  const saved = store.getDesk();
  store.close();
  store = openStore(path);
  t.after(() => store.close());
  assert.equal(store.previewCsv(sample).replayed, true);
  assert.deepEqual(confirm(store).batch, first.batch);
  assert.deepEqual(store.getDesk(), saved);
});
test("large or empty files fail before matching", (t) => {
  const store = storeFor(t);
  assert.throws(() => parseCsv("x".repeat(65537)), { status: 413 });
  assert.throws(() => parseCsv("\uFEFF"), { status: 422 });
  assert.throws(() => parseCsv(sampleCsv.split("\n")[0] + "\n"), {
    status: 422,
  });
  assert.throws(
    () =>
      store.previewCsv({
        csv:
          sampleCsv.split("\n")[0] +
          "\n" +
          (sampleCsv.split("\n")[1] + "\n").repeat(251),
      }),
    { status: 422 },
  );
});
test("sample-only service sends only the bundled file to the matcher", async (t) => {
  const { origin, post, store } = await http(t, "sample");
  assert.equal(
    await (await fetch(origin + "/api/imports/sample.csv")).text(),
    sampleCsv,
  );
  assert.equal((await post("preview", { csv: sampleCsv })).status, 403);
  assert.equal(
    (await post("preview", { sample: true, csv: sampleCsv })).status,
    403,
  );
  assert.equal(
    (await post("preview", { sample: true, extra: true })).status,
    400,
  );
  assert.equal((await post("preview", { csv: "x".repeat(2400) })).status, 413);
  const p = await (await post("preview", sample)).json();
  const two = await Promise.all(
    [1, 2].map(async () =>
      (
        await post("confirm", { ...sample, previewToken: p.previewToken })
      ).json(),
    ),
  );
  assert.deepEqual(two.map((x) => x.replayed).sort(), [false, true]);
  assert.equal(store.getDesk().batches.length, 2);
});
test("local HTTP accepts operator CSV, disabled mode refuses imports", async (t) => {
  const local = await http(t, "local"),
    disabled = await http(t, "disabled");
  const payload = {
    csv: sampleCsv.replaceAll("CSV-CASH-1117", "CSV-OWNED-01"),
  };
  const p = await (await local.post("preview", payload)).json();
  assert.equal(p.fileId, "CSV-OWNED-01");
  assert.equal(
    (await local.post("confirm", { ...payload, previewToken: p.previewToken }))
      .status,
    200,
  );
  assert.equal((await disabled.post("preview", sample)).status, 403);
  assert.equal(
    (
      await disabled.post("confirm", {
        ...sample,
        previewToken: p.previewToken,
      })
    ).status,
    403,
  );
});
