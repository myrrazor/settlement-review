export type Finding =
  | "amount"
  | "duplicate"
  | "missing"
  | "currency"
  | "matched";
export type CaseState = "open" | "waiting" | "escalated" | "matched";
export interface Evidence {
  id: string;
  amount: number;
  currency: string;
  batch: string;
}
export interface Case {
  id: string;
  reference: string;
  rail: string;
  amount: number;
  currency: string;
  finding: Finding;
  state: CaseState;
  version: number;
  explanation: string;
  customerStatus: string;
  settlements: Evidence[];
  audit: { label: string; at: string; source: string }[];
}
export interface Batch {
  source: "csv" | "fixture";
  digest: string | null;
  changedCases: string[];
  id: string;
  name: string;
  stamp: string;
  processed: string;
  received: number;
  inserted: number;
  matched: number;
  flagged: number;
}
export interface Desk {
  uploadMode: "local" | "sample" | "disabled";
  businessDate: string;
  matched: number;
  total: number;
  flagged: number;
  exposure: number;
  bands: Finding[];
  cases: Case[];
  batches: Batch[];
  nextFile: {
    id: string;
    received: number;
    name: string;
    applied: boolean;
    changedCases: string[];
  };
}
export const findingLabel: Record<Finding, string> = {
  amount: "Amount mismatch",
  duplicate: "Duplicate settlement",
  missing: "Missing settlement",
  matched: "Matched",
  currency: "Currency mismatch",
};
export const stateLabel: Record<CaseState, string> = {
  open: "Open",
  waiting: "Awaiting evidence",
  escalated: "Escalated",
  matched: "Cleared",
};
export const money = (n: number, currency = "CRD") =>
  currency +
  " " +
  (n / 100).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const businessDay = (day: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(day));
export const time = (s: string) =>
  new Intl.DateTimeFormat("en-GB", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(s));
