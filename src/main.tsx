import { useEffect, useState } from "react";
import {
  CalendarDays,
  CircleAlert,
  CircleCheck,
  FileCheck2,
  LoaderCircle,
  X,
} from "lucide-react";
import { businessDay, money, time } from "./types";
import type { Desk } from "./types";
import { createRoot } from "react-dom/client";
import { request } from "./api";
import { CsvImport } from "./components/CsvImport";
import { Summary } from "./components/Overview";
import { Queue } from "./components/ExceptionQueue";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./style.css";

function Header({
  tab,
  canImport,
  change,
}: {
  tab: string;
  canImport: boolean;
  change: (tab: string) => void;
}) {
  return (
    <header>
      <div className="navwrap">
        <div className="brand">
          <img src="./mark.svg" alt="" />
          Settlement Review
        </div>
        <nav aria-label="Primary">
          <button
            aria-current={tab === "desk" ? "page" : undefined}
            className={tab === "desk" ? "nav-active" : ""}
            onClick={() => change("desk")}
          >
            Cases
          </button>
          {canImport && (
            <button
              aria-current={tab === "csv" ? "page" : undefined}
              onClick={() => change("csv")}
            >
              Import CSV
            </button>
          )}
          <button
            aria-current={tab === "runs" ? "page" : undefined}
            className={tab === "runs" ? "nav-active" : ""}
            onClick={() => change("runs")}
          >
            Import history
          </button>
        </nav>
      </div>
    </header>
  );
}
function Runs({
  desk,
  recheck,
  showBatch,
  busy,
}: {
  desk: Desk;
  recheck: (id: string) => void;
  showBatch: (id: string) => void;
  busy: boolean;
}) {
  return (
    <section className="panel history">
      {desk.batches.map((b) => (
        <article key={b.id}>
          <div className="run-icon">
            <FileCheck2 size={22} />
          </div>
          <div className="run-main">
            <span className="kicker">{b.id}</span>
            <h3>{b.name}</h3>
            <p>
              {b.source === "csv" ? "Imported" : "Source file"} ·{" "}
              {time(b.stamp)} UTC
            </p>
          </div>
          <div className="run-stat">
            <strong>
              {b.inserted} / {b.received}
            </strong>
            <span>New / received</span>
          </div>
          <div className="run-stat">
            <strong>
              {b.matched} / {desk.total}
            </strong>
            <span>Matched after import</span>
          </div>
          {b.source === "csv" ? (
            <div className="receipt-action">
              <span>
                {b.changedCases.length} affected{" "}
                {b.changedCases.length === 1 ? "case" : "cases"}
              </span>
              {b.changedCases.length > 0 && (
                <button className="outline" onClick={() => showBatch(b.id)}>
                  View cases
                </button>
              )}
            </div>
          ) : (
            <button
              className="outline"
              disabled={busy}
              onClick={() => recheck(b.id)}
            >
              Recheck file
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
function App() {
  const [desk, setDesk] = useState<Desk | null>(null),
    [tab, setTab] = useState("desk"),
    [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("active");
  const [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  async function refresh() {
    setDesk(await request<Desk>("./api/desk"));
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  async function mutate(path: string, data: object, success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await request<{
        replayed?: boolean;
        batch?: { received: number; inserted: number };
      }>(path, data);
      await refresh();
      setNotice(
        result.replayed
          ? "This file was already imported. The records are unchanged."
          : result.batch
            ? "Imported " +
              result.batch.inserted +
              " new records. Skipped " +
              (result.batch.received - result.batch.inserted) +
              " repeat."
            : success,
      );
    } catch (e) {
      setError((e as Error).message);
      try {
        await refresh();
      } catch {
        /* retain the last visible snapshot */
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Header
        tab={tab}
        canImport={Boolean(desk?.uploadMode && desk.uploadMode !== "disabled")}
        change={(value) => {
          setTab(value);
          setNotice("");
          setError("");
        }}
      />
      <main>
        <div className="page-heading">
          <div>
            <h1>
              {tab === "desk"
                ? "Payment exceptions"
                : tab === "csv"
                  ? "Import a settlement file"
                  : "Import history"}
            </h1>
            {desk && (
              <p>
                {tab === "desk"
                  ? desk.matched +
                    " of " +
                    desk.total +
                    " checkouts matched. The " +
                    desk.flagged +
                    " under review total " +
                    money(desk.exposure) +
                    "."
                  : tab === "csv"
                    ? "Check the file against the ledger before saving it."
                    : desk.batches.length === 1
                      ? "1 file imported."
                      : desk.batches.length + " files imported."}
              </p>
            )}
          </div>
          {desk && (
            <div className="day">
              <CalendarDays size={15} />
              {businessDay(desk.businessDate)}
              <b>UTC</b>
            </div>
          )}
        </div>
        {error && (
          <div className="banner error" role="alert">
            <CircleAlert size={17} />
            {error}
            <button
              onClick={() => {
                setError("");
                refresh().catch((e) => setError(e.message));
              }}
            >
              Refresh
            </button>
          </div>
        )}
        {notice && (
          <div className="banner" role="status">
            <CircleCheck size={17} />
            {notice}
            <button aria-label="Dismiss notice" onClick={() => setNotice("")}>
              <X size={15} />
            </button>
          </div>
        )}
        {!desk && !error && (
          <div className="empty">
            <LoaderCircle className="spin" />
            Loading cases…
          </div>
        )}
        {desk &&
          (tab === "desk" ? (
            <>
              <Summary
                desk={desk}
                busy={busy}
                showingChanges={filter === "latest" && !query}
                showChanges={() => {
                  setQuery("");
                  setFilter(
                    filter === "latest" && !query ? "active" : "latest",
                  );
                }}
                run={() =>
                  mutate(
                    "./api/batches/" + desk.nextFile.id + "/import",
                    {},
                    "Settlement file imported.",
                  )
                }
              />
              <Queue
                term={query}
                setTerm={setQuery}
                filter={filter}
                setFilter={setFilter}
                desk={desk}
                busy={busy}
                review={(id, action, version) =>
                  mutate(
                    "./api/cases/" + id + "/review",
                    { action, version },
                    action === "escalate"
                      ? "Case marked for specialist review."
                      : "Case marked as awaiting evidence.",
                  )
                }
              />
            </>
          ) : tab === "csv" ? (
            <CsvImport
              mode={desk.uploadMode}
              onImported={async (id, replayed) => {
                await refresh();
                setTab("runs");
                setNotice(
                  replayed
                    ? "This file was already imported. Its original receipt is listed below."
                    : "Imported " + id + ".",
                );
              }}
            />
          ) : (
            <Runs
              desk={desk}
              busy={busy}
              showBatch={(id) => {
                setFilter("batch:" + id);
                setQuery("");
                setTab("desk");
                setNotice("");
              }}
              recheck={(id) =>
                mutate("./api/batches/" + id + "/import", {}, "File checked.")
              }
            />
          ))}
        <footer>
          Local reconciliation · No payments or messages are sent.
        </footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
