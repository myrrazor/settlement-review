import React, { useState } from "react";
import { Copy } from "lucide-react";
import { findingLabel, money, stateLabel, time } from "../types";
import type { Case } from "../types";
import { findingIcon } from "./Findings";

export function Inspector({
  row,
  review,
  busy,
}: {
  row: Case;
  review: (act: string) => void;
  busy: boolean;
}) {
  const [view, setView] = useState("Evidence");
  const [copy, setCopy] = useState("");
  const allowed = row.state === "open" || row.state === "waiting";
  const value = row.settlements.reduce((sum, r) => sum + r.amount, 0);
  const currencies = new Set(row.settlements.map((record) => record.currency));
  const settlementTotal =
    currencies.size > 1
      ? "Mixed currencies"
      : currencies.size === 1
        ? money(value, row.settlements[0].currency)
        : "Pending";
  async function copyStatus() {
    try {
      await navigator.clipboard.writeText(row.customerStatus);
      setCopy(row.customerStatus);
    } catch {
      setCopy("manual");
    }
  }
  return (
    <section className="panel detail">
      <div className="detail-heading">
        <div>
          <h2>{row.id}</h2>
          <span>{row.rail} checkout</span>
        </div>
        <span className={"state " + row.state}>{stateLabel[row.state]}</span>
      </div>
      <div className="detail-tabs" role="group" aria-label="Case detail views">
        {["Evidence", "Activity", "Customer update"].map((x) => (
          <button
            key={x}
            aria-pressed={view === x}
            className={view === x ? "chosen" : ""}
            onClick={() => setView(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {view === "Evidence" && (
        <div className="detail-body">
          <div className="finding-line">
            <span className={"mark " + row.finding}>
              {React.createElement(findingIcon[row.finding], { size: 18 })}
            </span>
            <div>
              <strong>{findingLabel[row.finding]}</strong>
              <p>
                {row.finding === "amount"
                  ? "The provider recorded " +
                    money(Math.abs(row.amount - value)) +
                    (value < row.amount ? " less" : " more") +
                    " than the checkout."
                  : row.explanation}
              </p>
            </div>
          </div>
          <div className="compare">
            <div>
              <small>Checkout</small>
              <b>{money(row.amount)}</b>
            </div>
            <div>
              <small>Settlement total</small>
              <b>{settlementTotal}</b>
            </div>
          </div>
          <dl>
            <div>
              <dt>Provider reference</dt>
              <dd>{row.reference}</dd>
            </div>
          </dl>
          {row.settlements.length ? (
            <table className="source-records" aria-label="Settlement records">
              <thead>
                <tr>
                  <th>Record</th>
                  <th>File</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {row.settlements.map((record) => (
                  <tr key={record.id}>
                    <td>{record.id}</td>
                    <td>{record.batch}</td>
                    <td>{money(record.amount, record.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="no-records">No provider records yet.</p>
          )}
          {allowed && (
            <div className="actions">
              {row.state === "open" && (
                <button
                  className="solid"
                  onClick={() => review("request_evidence")}
                  disabled={busy}
                >
                  Wait for evidence
                </button>
              )}
              <button
                className="outline"
                onClick={() => review("escalate")}
                disabled={busy}
              >
                Escalate case
              </button>
            </div>
          )}
        </div>
      )}
      {view === "Activity" && (
        <div className="detail-body timeline">
          {row.audit.map((event, i) => (
            <div key={i}>
              <span />
              <section>
                <strong>{event.label}</strong>
                <p>
                  {event.source} · {time(event.at)} UTC
                </p>
              </section>
            </div>
          ))}
        </div>
      )}
      {view === "Customer update" && (
        <div className="detail-body">
          <p className="customer-text">{row.customerStatus}</p>
          <button className="outline" onClick={copyStatus}>
            <Copy />
            {copy === row.customerStatus ? "Copied" : "Copy update"}
          </button>
          <small role="status">
            {copy === "manual" ? "Select the update text to copy it." : ""}
          </small>
        </div>
      )}
    </section>
  );
}
