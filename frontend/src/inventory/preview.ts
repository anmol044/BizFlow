const scaled = (raw: string) => {
  const [whole, decimal = ""] = raw.split(".");
  return BigInt(whole + decimal.padEnd(2, "0"));
};
export function preview(price: string, rate: string, inclusive: boolean) {
  if (
    !/^\d{1,12}(\.\d{1,2})?$/.test(price) ||
    !/^\d{1,3}(\.\d{1,2})?$/.test(rate)
  )
    return null;
  const gross = scaled(price),
    pct = scaled(rate);
  if (pct > 10000n) return null;
  const divisor = inclusive ? 10000n + pct : 10000n;
  const tax = (gross * pct + divisor / 2n) / divisor;
  const base = inclusive ? gross - tax : gross;
  return { base, tax, total: base + tax };
}
export const rupees = (paise: bigint) =>
  "₹" +
  (paise / 100n).toLocaleString("en-IN") +
  "." +
  (paise % 100n).toString().padStart(2, "0");
