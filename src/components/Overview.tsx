import { FileSpreadsheet, LoaderCircle } from "lucide-react";
import type { Desk } from "../types";

export function Summary({
  desk,
  run,
  showChanges,
  showingChanges,
  busy,
}: {
  desk: Desk;
  run: () => void;
  showChanges: () => void;
  showingChanges: boolean;
  busy: boolean;
}) {
  const file = desk.nextFile;
  return (
    <section className="import-line" aria-label="Supplemental settlement file">
      <FileSpreadsheet size={22} />
      <div>
        <strong>Supplemental settlement</strong>
        <span>
          <code>{file.id}</code> · {file.received} records
          {file.applied ? " · Imported" : ""}
        </span>
      </div>
      <button
        className="solid"
        onClick={file.applied ? showChanges : run}
        disabled={busy}
      >
        {busy && <LoaderCircle className="spin" size={14} />}
        {showingChanges
          ? "Show unresolved cases"
          : file.applied
            ? "Show " + file.changedCases.length + " changed cases"
            : "Import file"}
      </button>
    </section>
  );
}
