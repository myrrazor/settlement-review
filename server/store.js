import { DatabaseSync } from "node:sqlite";
import {
  businessDate,
  checkouts,
  files,
  firstFile,
  nextFile,
} from "./fixtures.js";

import { DeskError } from "./errors.js";
import { parseCsv, sampleCsv, digestOf, csvError } from "./csv.js";
export { DeskError } from "./errors.js";

function sameRecord(left, right) {
  return ["reference", "rail", "amount", "currency"].every(
    (key) => left[key] === right[key],
  );
}
const explanations = {
  amount: "One settlement arrived, but its amount differs from checkout.",
  missing: "No settlement has arrived for this checkout reference and channel.",
  duplicate: "Multiple distinct settlement records reference one checkout.",
  matched: "One settlement agrees with the checkout amount and currency.",
  currency: "The settlement and checkout use different currencies.",
};
const statuses = {
  matched:
    "We have confirmed this payment. You do not need to pay again.",
  open: "We are checking these payment details. Please keep your receipt and avoid making another payment.",
  waiting:
    "We are waiting for confirmation of your payment details. Please keep your receipt for reference.",
  escalated:
    "Your payment needs a further review. Please keep your receipt while we check it.",
};
const actions = {
  request_evidence: { state: "waiting", label: "Marked as awaiting evidence" },
  escalate: { state: "escalated", label: "Marked for specialist review" },
};

export function classify(checkout, records) {
  if (!records.length) return "missing";
  if (records.length > 1) return "duplicate";
  if (records[0].currency !== checkout.currency) return "currency";
  return records[0].amount === checkout.amount ? "matched" : "amount";
}

export function openStore(
  path = ":memory:",
  now = () => new Date().toISOString(),
  uploadMode = "local",
) {
  if (!["local", "sample", "disabled"].includes(uploadMode))
    throw new Error("SETTLEMENT_UPLOADS must be local, sample or disabled.");
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS checkout (
      id TEXT PRIMARY KEY, reference TEXT NOT NULL, rail TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0), currency TEXT NOT NULL, UNIQUE(reference, rail)
    );
    CREATE TABLE IF NOT EXISTS batch (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, stamp TEXT NOT NULL, processed TEXT NOT NULL,
      received INTEGER NOT NULL, inserted INTEGER NOT NULL, matched INTEGER NOT NULL, flagged INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS csv_manifest (
      batch TEXT PRIMARY KEY REFERENCES batch(id), digest TEXT NOT NULL, changes TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settlement (
      id TEXT PRIMARY KEY, reference TEXT NOT NULL, rail TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount > 0),
      currency TEXT NOT NULL, batch TEXT NOT NULL REFERENCES batch(id), FOREIGN KEY(reference,rail) REFERENCES checkout(reference,rail)
    );
    CREATE INDEX IF NOT EXISTS settlement_reference ON settlement(reference, rail);
    CREATE TABLE IF NOT EXISTS assessment (
      checkout TEXT PRIMARY KEY REFERENCES checkout(id), finding TEXT NOT NULL, state TEXT NOT NULL,
      version INTEGER NOT NULL, record_count INTEGER NOT NULL, was_flagged INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY, checkout TEXT NOT NULL REFERENCES checkout(id),
      at TEXT NOT NULL, label TEXT NOT NULL, source TEXT NOT NULL
    );
  `);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const one = (sql, ...params) => db.prepare(sql).get(...params);
  const write = (sql, ...params) => db.prepare(sql).run(...params);
  function transaction(fn, begin = "BEGIN IMMEDIATE") {
    db.exec(begin);
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function log(id, at, label, source) {
    write(
      "INSERT INTO audit(checkout,at,label,source) VALUES(?,?,?,?)",
      id,
      at,
      label,
      source,
    );
  }
  function apply(file, at) {
    const existing = one("SELECT * FROM batch WHERE id=?", file.id);
    if (existing) return { replayed: true, batch: existing };
    write(
      "INSERT INTO batch VALUES(?,?,?,?,?,0,0,0)",
      file.id,
      file.name,
      file.stamp,
      at,
      file.rows.length,
    );
    let inserted = 0;
    for (const row of file.rows) {
      const old = one("SELECT * FROM settlement WHERE id=?", row.id);
      if (old) {
        if (!sameRecord(old, row))
          throw new DeskError(409, "Settlement ID has conflicting evidence.");
        continue;
      }
      write(
        "INSERT INTO settlement VALUES(?,?,?,?,?,?)",
        row.id,
        row.reference,
        row.rail,
        row.amount,
        row.currency,
        file.id,
      );
      inserted++;
    }
    let matched = 0;
    const ledger = all("SELECT * FROM checkout ORDER BY id");
    for (const row of ledger) {
      const records = all(
        "SELECT * FROM settlement WHERE reference=? AND rail=?",
        row.reference,
        row.rail,
      );
      const finding = classify(row, records);
      if (finding === "matched") matched++;
      const old = one("SELECT * FROM assessment WHERE checkout=?", row.id);
      if (old && old.finding === finding && old.record_count === records.length)
        continue;
      const state = finding === "matched" ? "matched" : "open";
      const wasFlagged = finding !== "matched" || old?.was_flagged ? 1 : 0;
      write(
        `INSERT INTO assessment VALUES(?,?,?,?,?,?) ON CONFLICT(checkout) DO UPDATE SET
        finding=excluded.finding,state=excluded.state,version=excluded.version,
        record_count=excluded.record_count,was_flagged=excluded.was_flagged`,
        row.id,
        finding,
        state,
        (old?.version ?? 0) + 1,
        records.length,
        wasFlagged,
      );
      log(row.id, at, explanations[finding], file.id);
    }
    write(
      "UPDATE batch SET inserted=?,matched=?,flagged=? WHERE id=?",
      inserted,
      matched,
      ledger.length - matched,
      file.id,
    );
    return {
      replayed: false,
      batch: one("SELECT * FROM batch WHERE id=?", file.id),
    };
  }
  function planImport(file) {
    const previous = one(
      "SELECT b.*,m.digest,m.changes FROM batch b JOIN csv_manifest m ON b.id=m.batch WHERE b.id=?",
      file.id,
    );
    if (previous) {
      if (previous.digest !== file.digest)
        throw new DeskError(
          409,
          "This batch ID belongs to a different file. Use a new batch ID for new evidence.",
        );
      return {
        fileId: file.id,
        received: previous.received,
        inserted: previous.inserted,
        repeated: previous.received - previous.inserted,
        replayed: true,
        changes: JSON.parse(previous.changes),
        records: [],
        digest: file.digest,
        previewToken: digestOf([file.digest, "received"]),
      };
    }
    const recordsToReview = [];
    const receipts = new Map();
    const touched = new Map();
    let inserted = 0;
    for (const [index, row] of file.rows.entries()) {
      const line = index + 2;
      const checkout = one(
        `SELECT c.*,a.finding,a.version FROM checkout c JOIN assessment a ON c.id=a.checkout
        WHERE c.reference=? AND c.rail=?`,
        row.reference,
        row.rail,
      );
      if (!checkout)
        throw csvError(line, "No checkout has this reference and channel.");
      if (row.currency !== checkout.currency)
        throw csvError(line, "Currency differs from the checkout.");
      const old =
        receipts.get(row.id) ??
        one("SELECT * FROM settlement WHERE id=?", row.id);
      recordsToReview.push({
        id: row.id,
        checkout: checkout.id,
        amount: row.amount,
        currency: row.currency,
        action: old ? "Repeat" : "Add",
      });
      if (old) {
        if (!sameRecord(row, old))
          throw csvError(
            line,
            "Settlement " + row.id + " already has different evidence.",
            409,
          );
        continue;
      }
      receipts.set(row.id, row);
      inserted++;
      if (!touched.has(checkout.id)) {
        const records = all(
          "SELECT * FROM settlement WHERE reference=? AND rail=?",
          row.reference,
          row.rail,
        );
        touched.set(checkout.id, { checkout, records });
      }
      touched.get(checkout.id).records.push(row);
    }
    const changes = Array.from(touched.values(), ({ checkout, records }) => ({
      checkout: checkout.id,
      before: checkout.finding,
      after: classify(checkout, records),
    }));
    const revisions = Array.from(touched.values(), ({ checkout }) => [
      checkout.id,
      checkout.version,
    ]);
    return {
      fileId: file.id,
      received: file.rows.length,
      inserted,
      repeated: file.rows.length - inserted,
      replayed: false,
      records: recordsToReview,
      changes,
      digest: file.digest,
      previewToken: digestOf([file.digest, inserted, changes, revisions]),
    };
  }

  function readUpload(input) {
    if (uploadMode === "disabled")
      throw new DeskError(403, "CSV imports are disabled in this workspace.");
    if (input.sample === true && input.csv === undefined)
      return parseCsv(sampleCsv);
    if (uploadMode !== "local")
      throw new DeskError(
        403,
        "This shared demo accepts only the bundled sample.",
      );
    if (typeof input.csv !== "string" || input.sample !== undefined)
      throw new DeskError(400, "Choose a CSV file or the bundled sample.");
    return parseCsv(input.csv);
  }
  transaction(() => {
    if (one("SELECT id FROM batch WHERE id=?", firstFile)) return;
    for (const row of checkouts)
      write(
        "INSERT INTO checkout VALUES(?,?,?,?,?)",
        row.id,
        row.reference,
        row.rail,
        row.amount,
        row.currency,
      );
    apply(files[firstFile], files[firstFile].stamp);
  });
  function getDesk() {
    // A single read transaction keeps all panels on the same committed snapshot.
    db.exec("BEGIN");
    try {
      const rows =
        all(`SELECT c.*,a.finding,a.state,a.version,a.was_flagged FROM checkout c
        JOIN assessment a ON c.id=a.checkout ORDER BY c.id`);
      const cases = rows
        .filter((row) => row.was_flagged)
        .map((row) => ({
          ...row,
          explanation: explanations[row.finding],
          customerStatus: statuses[row.state],
          settlements: all(
            "SELECT id, amount, currency, batch FROM settlement WHERE reference=? AND rail=? ORDER BY id",
            row.reference,
            row.rail,
          ),
          audit: all(
            "SELECT at,label,source FROM audit WHERE checkout=? ORDER BY id DESC",
            row.id,
          ),
        }));
      const batches = all(
        `SELECT b.*, m.digest, m.changes FROM batch b LEFT JOIN csv_manifest m ON b.id=m.batch ORDER BY b.rowid DESC`,
      ).map(({ changes, ...row }) => ({
        ...row,
        source: row.digest ? "csv" : "fixture",
        changedCases: changes
          ? JSON.parse(changes).map((change) => change.checkout)
          : cases
              .filter((c) => c.audit.some((event) => event.source === row.id))
              .map((c) => c.id),
      }));
      const matched = rows.filter((row) => row.finding === "matched").length;
      const result = {
        uploadMode,
        businessDate,
        matched,
        total: rows.length,
        flagged: rows.length - matched,
        exposure: rows
          .filter((row) => row.finding !== "matched")
          .reduce((n, row) => n + row.amount, 0),
        bands: rows.map((row) => row.finding),
        cases,
        batches,
        nextFile: {
          id: nextFile,
          received: files[nextFile].rows.length,
          name: files[nextFile].name,
          changedCases: cases
            .filter((row) =>
              row.audit.some((event) => event.source === nextFile),
            )
            .map((row) => row.id),
          applied: batches.some((row) => row.id === nextFile),
        },
      };
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return {
    getDesk,
    uploadMode,
    previewCsv(input) {
      const file = readUpload(input);
      return transaction(() => planImport(file), "BEGIN");
    },
    confirmCsv(input) {
      const file = readUpload(input);
      if (
        typeof input.previewToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.previewToken)
      )
        throw new DeskError(400, "Preview this file before importing it.");
      return transaction(() => {
        const plan = planImport(file);
        if (plan.replayed)
          return {
            replayed: true,
            batch: one("SELECT * FROM batch WHERE id=?", file.id),
          };
        if (input.previewToken !== plan.previewToken)
          throw new DeskError(
            409,
            "The evidence or file changed after preview. Preview the file again.",
          );
        const stamp = now();
        const result = apply({ ...file, stamp }, stamp);
        write(
          "INSERT INTO csv_manifest(batch,digest,changes) VALUES(?,?,?)",
          file.id,
          file.digest,
          JSON.stringify(plan.changes),
        );
        return result;
      });
    },
    close: () => db.close(),
    importFile(id) {
      if (!Object.hasOwn(files, id))
        throw new DeskError(404, "Unknown synthetic file.");
      return transaction(() => apply(files[id], now()));
    },
    review(id, action, version) {
      if (
        !Object.hasOwn(actions, action) ||
        !Number.isSafeInteger(version) ||
        version < 1
      )
        throw new DeskError(
          400,
          "A valid review action and positive version are required.",
        );
      return transaction(() => {
        const old = one("SELECT * FROM assessment WHERE checkout=?", id);
        if (!old || !old.was_flagged)
          throw new DeskError(404, "Exception not found.");
        if (old.version !== version)
          throw new DeskError(
            409,
            "This case changed. Review the latest evidence before continuing.",
          );
        const next = actions[action];
        if (
          old.state === "matched" ||
          old.state === "escalated" ||
          old.state === next.state
        )
          throw new DeskError(409, "This case does not allow that action.");
        write(
          "UPDATE assessment SET state=?,version=version+1 WHERE checkout=?",
          next.state,
          id,
        );
        log(id, now(), next.label, "Demo analyst");
        return { id, state: next.state, version: version + 1 };
      });
    },
  };
}
