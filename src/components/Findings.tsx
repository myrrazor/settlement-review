import {
  Banknote,
  CheckCheck,
  FileClock,
  Files,
  GitCompareArrows,
} from "lucide-react";
import { findingLabel } from "../types";
import type { Finding } from "../types";

export const findingIcon = {
  amount: GitCompareArrows,
  duplicate: Files,
  missing: FileClock,
  currency: Banknote,
  matched: CheckCheck,
};
export function Flag({ kind }: { kind: Finding }) {
  const Icon = findingIcon[kind];
  return (
    <span className={"flag " + kind}>
      <Icon size={14} />
      {findingLabel[kind]}
    </span>
  );
}
