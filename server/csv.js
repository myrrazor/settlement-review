import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DeskError } from "./errors.js";

export const sampleCsv = readFileSync(
  new URL("./sample-settlement.csv", import.meta.url),
  "utf8",
);
export const csvLimit = 64 * 1024;
const header =
  "schema_version,batch_id,settlement_id,reference,channel,currency,amount_minor";
const channels = new Set(["BNPL", "Card", "Cash", "Transfer"]);
const identifier = /^[A-Z0-9][A-Z0-9-]{0,47}$/;
export const digestOf = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function csvError(line, message, status = 422) {
  return new DeskError(status, "Line " + line + ": " + message);
}

// Version 1 contains only scalar identifiers, channel names and positive integers.
// An optional pair of CSV quotes around a field does not change its value.
function fields(line, lineNo) {
  return line.split(",").map((field) => {
    if (/^"[^",\r\n]*"$/.test(field)) return field.slice(1, -1);
    if (field.includes('"')) throw csvError(lineNo, "Invalid quoted field.");
    return field;
  });
}
export function parseCsv(csv) {
  if (typeof csv !== "string" || !csv)
    throw new DeskError(400, "Select a UTF-8 CSV file.");
  if (Buffer.byteLength(csv, "utf8") > csvLimit)
    throw new DeskError(413, "The CSV exceeds 64 KiB.");
  const lines = csv
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (!lines.length || fields(lines[0], 1).join(",") !== header)
    throw csvError(
      1,
      "Expected the version 1 header. Download the sample to see the column order.",
    );
  if (lines.length < 2 || lines.length > 251)
    throw new DeskError(422, "Include between 1 and 250 data rows.");
  let fileId;
  const rows = lines.slice(1).map((line, index) => {
    const lineNo = index + 2;
    const values = fields(line, lineNo);
    if (values.length !== 7) throw csvError(lineNo, "Expected seven fields.");
    const [version, batch, id, reference, rail, currency, amount] = values;
    if (version !== "1")
      throw csvError(lineNo, "Unsupported schema version. Use 1.");
    if (!/^CSV-[A-Z0-9][A-Z0-9-]{0,43}$/.test(batch))
      throw csvError(
        lineNo,
        "Batch ID must start with CSV- and contain up to 48 uppercase letters, digits or hyphens.",
      );
    if (fileId && batch !== fileId)
      throw csvError(
        lineNo,
        "All records in the file must have the same batch ID.",
      );
    fileId = batch;
    if (!identifier.test(id) || !identifier.test(reference))
      throw csvError(
        lineNo,
        "Use 1 to 48 uppercase letters, digits or hyphens for the settlement ID and reference.",
      );
    if (!channels.has(rail))
      throw csvError(
        lineNo,
        "Unknown channel. Use BNPL, Card, Cash or Transfer.",
      );
    if (currency !== "CRD")
      throw csvError(lineNo, "Only CRD settlements are supported.");
    if (!/^[1-9][0-9]{0,10}$/.test(amount))
      throw csvError(
        lineNo,
        "Amount must be a positive whole number of minor units, up to 11 digits.",
      );
    return { id, reference, rail, currency, amount: Number(amount) };
  });
  return {
    id: fileId,
    name: "Uploaded settlement",
    rows,
    digest: digestOf([1, fileId, rows]),
  };
}
