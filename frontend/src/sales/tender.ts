import { paise, decimal } from "./draft";
export const methods = ["CASH", "UPI", "CARD"] as const;
export type Method = (typeof methods)[number];
export type Mode = Method | "CREDIT" | "SPLIT";
export const empty = { CASH: "", UPI: "", CARD: "" };
export function tender(total: bigint, mode: Mode, amounts: typeof empty) {
  const values = methods.map((m) =>
    mode === m
      ? paise(amounts[m] || decimal(total))
      : mode === "SPLIT"
        ? paise(amounts[m] || "0")
        : 0n,
  );
  const [cash, upi, card] = values;
  if (cash === null || upi === null || card === null)
    return { error: "Use positive amounts with up to two decimal places." };
  const digital = upi + card;
  if (digital > total)
    return { error: "UPI and card payments exceed the invoice total." };
  const balance = total - digital - cash;
  if (total > 0n && balance === total && mode !== "CREDIT")
    return { error: "Select Udhaar for a fully unpaid bill." };
  return {
    due: balance > 0n ? balance : 0n,
    change: balance < 0n ? -balance : 0n,
    body: { cash: decimal(cash), upi: decimal(upi), card: decimal(card) },
  };
}
