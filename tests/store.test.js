import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openStore, classify } from "../server/store.js";
import { nextFile } from "../server/fixtures.js";

function memory(t) {
  const store = openStore();
  t.after(() => store.close());
  return store;
}
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), "settlement-review-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "desk.sqlite");
}
test("initial snapshot agrees with checkout and settlement amounts in minor units", (t) => {
  const desk = memory(t).getDesk();
  assert.deepEqual(
    [desk.total, desk.matched, desk.flagged, desk.cases.length],
    [32, 27, 5, 5],
  );
  const first = desk.cases[0];
  assert.deepEqual(
    [first.amount, first.settlements[0].amount, first.finding],
    [128000, 124000, "amount"],
  );
  assert.equal(
    desk.exposure,
    desk.cases.reduce((sum, c) => sum + c.amount, 0),
  );
});
test("classification handles absent, exact, currency, underpayment and distinct duplicate records", () => {
  const row = { amount: 12500, currency: "CRD" };
  for (const [records, want] of [
    [[], "missing"],
    [[row], "matched"],
    [[{ ...row, currency: "XXX" }], "currency"],
    [[{ ...row, amount: 12499 }], "amount"],
    [[{ ...row, amount: 12501 }], "amount"],
    [[row, row], "duplicate"],
  ])
    assert.equal(classify(row, records), want);
});
test("a repeat source record is skipped while a distinct matching-reference record is flagged", (t) => {
  const store = memory(t);
  const result = store.importFile(nextFile);
  assert.deepEqual(
    [result.batch.received, result.batch.inserted, result.replayed],
    [3, 2, false],
  );
  const desk = store.getDesk();
  assert.equal(desk.cases.find((x) => x.id === "RN-1044").finding, "duplicate");
  assert.equal(desk.cases.find((x) => x.id === "RN-1053").finding, "matched");
  assert.equal(
    desk.cases.find((x) => x.id === "RN-1042").settlements.length,
    1,
  );
  assert.deepEqual(desk.nextFile.changedCases, ["RN-1044", "RN-1053"]);
  assert.equal(desk.batches.length, 2);
  assert.equal(desk.cases.length, 6);
  assert.equal(desk.bands.filter((x) => x !== "matched").length, desk.flagged);
});
test("repeat delivery remains idempotent across a database restart", (t) => {
  const path = temporary(t);
  let store = openStore(path);
  store.importFile(nextFile);
  store.review("RN-1042", "request_evidence", 1);
  const snapshot = store.getDesk();
  store.close();
  store = openStore(path);
  t.after(() => store.close());
  assert.equal(store.importFile(nextFile).replayed, true);
  assert.deepEqual(store.getDesk(), snapshot);
});
test("review requires the latest evidence and rejects a second terminal disposition", (t) => {
  const store = memory(t);
  store.review("RN-1042", "request_evidence", 1);
  assert.throws(() => store.review("RN-1042", "escalate", 1), { status: 409 });
  const row = store.getDesk().cases.find((x) => x.id === "RN-1042");
  assert.equal(row.state, "waiting");
  assert.equal(row.audit.length, 2);
  assert.equal(row.audit[0].label, "Marked as awaiting evidence");
  assert.ok(!row.customerStatus.includes(row.reference));
  store.review(row.id, "escalate", row.version);
  assert.throws(
    () => store.review(row.id, "request_evidence", row.version + 1),
    { status: 409 },
  );
});
test("new evidence changes reviewed cases, unrelated imports retain their review", (t) => {
  const store = memory(t);
  store.review("RN-1053", "request_evidence", 1);
  store.review("RN-1042", "escalate", 1);
  store.importFile(nextFile);
  const cases = store.getDesk().cases;
  const cleared = cases.find((x) => x.id === "RN-1053");
  assert.equal(cleared.state, "matched");
  assert.equal(cleared.version, 3);
  assert.equal(cleared.audit.length, 3);
  assert.throws(() => store.review(cleared.id, "escalate", 2), { status: 409 });
  assert.throws(() => store.review(cleared.id, "escalate", 3), { status: 409 });
  assert.equal(cases.find((x) => x.id === "RN-1042").state, "escalated");
});
test("conflicting evidence identity rolls back earlier rows and batch metadata", (t) => {
  const path = temporary(t);
  const store = openStore(path);
  t.after(() => store.close());
  const fixture = new DatabaseSync(path);
  fixture
    .prepare("UPDATE settlement SET amount=amount+1 WHERE id='SE-1042A'")
    .run();
  fixture.close();
  const before = store.getDesk();
  assert.throws(() => store.importFile(nextFile), { status: 409 });
  assert.deepEqual(store.getDesk(), before);
});
test("invalid fixture and action inputs do not change state", (t) => {
  const store = memory(t);
  const snapshot = store.getDesk();
  assert.throws(() => store.importFile("not-a-file"), { status: 404 });
  assert.throws(() => store.review("RN-1043", "escalate", 1), { status: 404 });
  assert.throws(() => store.review("RN-1042", "release", 1), { status: 400 });
  assert.throws(() => store.review("RN-1042", "escalate", -1), { status: 400 });
  assert.deepEqual(store.getDesk(), snapshot);
});
