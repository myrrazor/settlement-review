// Fictional checkouts, references and source files. Integer amounts are minor units of CRD.
export const businessDate = "2026-11-17";
export const firstFile = "SET-1117-A";
export const nextFile = "SET-1117-B";
const channels = ["BNPL", "Transfer", "Card", "Cash"];
export const checkouts = Array.from({ length: 32 }, (_, index) => {
  const number = 1042 + index;
  return {
    id: "RN-" + number,
    reference: "PX-" + (787210 + index * 13),
    rail: channels[index % channels.length],
    amount: index === 0 ? 128000 : 38600 + ((index * 19753) % 144000),
    currency: "CRD",
  };
});

function settlement(checkout, suffix, amount = checkout.amount) {
  return {
    id: "SE-" + checkout.id.slice(3) + suffix,
    reference: checkout.reference,
    rail: checkout.rail,
    amount,
    currency: checkout.currency,
  };
}
const initial = checkouts.flatMap((row, index) => {
  if (index === 11 || index === 23) return [];
  if (index === 6) return [settlement(row, "A"), settlement(row, "B")];
  if (index === 0 || index === 28)
    return [settlement(row, "A", row.amount - (index === 0 ? 4000 : 1800))];
  return [settlement(row, "A")];
});
export const files = {
  [firstFile]: {
    id: firstFile,
    name: "Morning settlement",
    stamp: "2026-11-17T01:00:00Z",
    rows: initial,
  },
  [nextFile]: {
    id: nextFile,
    name: "Supplemental settlement",
    stamp: "2026-11-17T03:30:00Z",
    rows: [
      settlement(checkouts[11], "A"),
      settlement(checkouts[2], "B"),
      initial[0],
    ],
  },
};
