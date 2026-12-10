import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  ListFilter,
  Search,
  X,
} from "lucide-react";
import { findingLabel, money, stateLabel } from "../types";
import type { Desk } from "../types";
import { Flag } from "./Findings";
import { Inspector } from "./CaseInspector";

export function Queue({
  desk,
  term,
  setTerm,
  filter,
  setFilter,
  review,
  busy,
}: {
  desk: Desk;
  term: string;
  setTerm: (value: string) => void;
  filter: string;
  setFilter: (value: string) => void;
  review: (id: string, action: string, version: number) => void;
  busy: boolean;
}) {
  const [selected, setSelected] = useState(desk.cases[0]?.id || "");
  const selectedBatch = filter.startsWith("batch:")
    ? desk.batches.find((batch) => batch.id === filter.slice(6))
    : undefined;
  const rows = desk.cases.filter(
    (x) =>
      (filter === "all" ||
        (selectedBatch
          ? selectedBatch.changedCases.includes(x.id)
          : filter === "latest"
            ? desk.nextFile.changedCases.includes(x.id)
            : filter === "active"
              ? x.state !== "matched"
              : x.state === filter)) &&
      (x.id + " " + x.rail + " " + x.reference + " " + findingLabel[x.finding])
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  const active = rows.find((x) => x.id === selected) ?? rows[0];
  return (
    <div className="workgrid">
      <section className="panel queue">
        <div className="queue-head">
          <div className="queue-title">
            <h2>
              Cases <span className="count">({rows.length})</span>
            </h2>
          </div>
          <label className="filter">
            <ListFilter size={14} />
            <select
              aria-label="Filter case state"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="active">Unresolved</option>
              {selectedBatch && (
                <option value={filter}>Changed in {selectedBatch.id}</option>
              )}
              {desk.nextFile.applied && (
                <option value="latest">Changed in {desk.nextFile.id}</option>
              )}
              <option value="open">Open</option>
              <option value="waiting">Awaiting evidence</option>
              <option value="escalated">Escalated</option>
              <option value="matched">Cleared</option>
              <option value="all">All cases</option>
            </select>
            <ChevronDown size={12} />
          </label>
        </div>
        <div className="search">
          <Search size={16} />
          <input
            placeholder="Find checkout, reference or channel"
            aria-label="Search exception queue"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          {term && (
            <button aria-label="Clear search" onClick={() => setTerm("")}>
              <X size={15} />
            </button>
          )}
        </div>
        <div className="colnames">
          <span>Checkout</span>
          <span>Exception</span>
          <span>Amount</span>
          <i />
        </div>
        <div className="rows">
          {rows.map((row) => (
            <button
              key={row.id}
              onClick={() => {
                setSelected(row.id);
                if (window.matchMedia("(max-width:760px)").matches)
                  requestAnimationFrame(() =>
                    document
                      .querySelector(".detail")
                      ?.scrollIntoView({ block: "start" }),
                  );
              }}
              aria-pressed={active?.id === row.id}
              className={"qrow " + (active?.id === row.id ? "selected" : "")}
            >
              <span className="ref">
                <b>{row.id}</b>
                <small>
                  {row.rail} <i>·</i> {stateLabel[row.state]}
                </small>
              </span>
              <Flag kind={row.finding} />
              <span className="amt">{money(row.amount)}</span>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
        {!rows.length && (
          <div className="empty">
            <Search />
            <strong>No matching cases</strong>
            <p>Try a different reference or case state.</p>
          </div>
        )}
      </section>
      {active ? (
        <Inspector
          key={active.id}
          row={active}
          review={(act) => review(active.id, act, active.version)}
          busy={busy}
        />
      ) : (
        <section className="panel empty detail">
          <FileText />
          <strong>No case selected</strong>
        </section>
      )}
    </div>
  );
}
