import { decimal } from "../sales/draft";
export const units = [500, 200, 100, 50, 20, 10, 5, 2, 1];
export function counted(counts: Record<string, string>, extra: string) {
  let total = 0n;
  for (const unit of units) {
    const input = counts[unit] || "0";
    if (!/^\d{1,7}$/.test(input)) return null;
    total += BigInt(input) * BigInt(unit) * 100n;
  }
  if (!/^\d{1,2}$/.test(extra || "0")) return null;
  return decimal(total + BigInt(extra || "0"));
}
