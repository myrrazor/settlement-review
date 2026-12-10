import { useState } from "react";
import { request } from "../api";
import { findingLabel, money } from "../types";
import type { Desk, Finding } from "../types";

type Source = { csv: string } | { sample: true };
interface Preview {
  records: {
    id: string;
    checkout: string;
    amount: number;
    currency: string;
    action: "Add" | "Repeat";
  }[];
  fileId: string;
  received: number;
  inserted: number;
  repeated: number;
  replayed: boolean;
  digest: string;
  previewToken: string;
  changes: { checkout: string; before: Finding; after: Finding }[];
}
export function CsvImport({
  mode,
  onImported,
}: {
  mode: Desk["uploadMode"];
  onImported: (id: string, replayed: boolean) => Promise<void>;
}) {
  const [source, setSource] = useState<Source | null>(null);
  const [selectedName, setSelectedName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function inspect(input: Source, name: string) {
    setSource(input);
    setSelectedName(name);
    setPreview(null);
    setError("");
    setBusy(true);
    try {
      setPreview(await request<Preview>("./api/imports/preview", input));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function choose(file?: File) {
    if (!file) return;
    setError("");
    setPreview(null);
    setSource(null);
    setSelectedName(file.name);
    setBusy(true);
    try {
      if (file.size > 65536) throw new Error("The CSV exceeds 64 KiB.");
      const csv = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      await inspect({ csv }, file.name);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? "Save the file as UTF-8 CSV and try again."
          : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!preview || !source) return;
    setBusy(true);
    setError("");
    try {
      const result = await request<{
        replayed: boolean;
        batch: { id: string };
      }>("./api/imports/confirm", {
        ...source,
        previewToken: preview.previewToken,
      });
      await onImported(result.batch.id, result.replayed);
    } catch (err) {
      setError((err as Error).message);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="csv-panel" aria-label="CSV import">
      <div className="file-choice">
        <div>
          <h2>Settlement CSV</h2>
          <p>
            {mode === "local"
              ? "Version 1 accepts up to 250 records in CRD. Enter amounts as whole minor units."
              : "The shared demo accepts the example file. Run the app locally to choose your own CSV."}
          </p>
        </div>
        <a href="./api/imports/sample.csv" download="sample-settlement.csv">
          Download sample
        </a>
      </div>
      <div className="csv-controls">
        {mode === "local" && (
          <label className={"outline file-picker" + (busy ? " disabled" : "")}>
            Choose CSV file
            <input
              aria-label="Choose CSV file"
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                void choose(file);
              }}
            />
          </label>
        )}
        <button
          className="outline"
          disabled={busy}
          onClick={() => inspect({ sample: true }, "sample-settlement.csv")}
        >
          Preview sample
        </button>
        {busy && <span role="status">Processing file…</span>}
      </div>
      {error && (
        <div className="csv-error" role="alert">
          {error}
          {source && (
            <button
              className="outline"
              disabled={busy}
              onClick={() => inspect(source, selectedName)}
            >
              Preview again
            </button>
          )}
        </div>
      )}
      {preview && (
        <section className="csv-preview">
          <div className="file-choice">
            <div>
              <h2>{preview.replayed ? "Saved receipt" : "Import preview"}</h2>
              <p>
                <code>{preview.fileId}</code> · {selectedName}
              </p>
            </div>
          </div>
          <p>
            {preview.replayed
              ? "This batch already exists. Its original receipt lists "
              : "This file contains "}
            {preview.inserted} new{" "}
            {preview.inserted === 1 ? "record" : "records"} and{" "}
            {preview.repeated} {preview.repeated === 1 ? "repeat" : "repeats"}.
          </p>
          {preview.records.length > 0 && (
            <details className="csv-records" open={preview.records.length <= 5}>
              <summary>Source records ({preview.records.length})</summary>
              <div>
                <table aria-label="Source records">
                  <thead>
                    <tr>
                      <th>Record</th>
                      <th>Checkout</th>
                      <th>Amount</th>
                      <th>Import</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.records.map((r, i) => (
                      <tr key={i}>
                        <td>{r.id}</td>
                        <td>{r.checkout}</td>
                        <td>{money(r.amount, r.currency)}</td>
                        <td>{r.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {preview.changes.length ? (
            <table aria-label="Case changes">
              <thead>
                <tr>
                  <th>Checkout</th>
                  <th>Before import</th>
                  <th>After import</th>
                </tr>
              </thead>
              <tbody>
                {preview.changes.map((change) => (
                  <tr key={change.checkout}>
                    <td>{change.checkout}</td>
                    <td>{findingLabel[change.before]}</td>
                    <td>{findingLabel[change.after]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>
              {preview.replayed
                ? "No case changed in this import."
                : "All records already exist. Confirm to save the file receipt."}
            </p>
          )}
          <div className="csv-controls">
            <button className="solid" disabled={busy} onClick={confirm}>
              {preview.replayed ? "View saved receipt" : "Confirm import"}
            </button>
            <button
              className="outline"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setSource(null);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
