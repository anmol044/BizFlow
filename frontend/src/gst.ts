export interface GstPreview {
  basePaise: bigint;
  taxPaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  finalPaise: bigint;
  base: string;
  tax: string;
  cgst: string;
  sgst: string;
  final: string;
  inclusive: boolean;
}

function parseScaled(raw: string, decimals: number): bigint | null {
  const s = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [intPart, fracPart = ""] = s.split(".");
  if (fracPart.length > decimals) {
    // Allow extra zeros only; otherwise reject invalid excess precision.
    if (/[^0]/.test(fracPart.slice(decimals))) return null;
  }
  const padded = fracPart.padEnd(decimals, "0").slice(0, decimals);
  return BigInt(intPart + padded);
}

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r * 2n >= denominator ? q + 1n : q;
}

function formatIndianInteger(digits: string): string {
  const clean = digits.replace(/^0+(?=\d)/, "");
  if (clean.length <= 3) return clean;
  const lastThree = clean.slice(-3);
  const rest = clean.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + lastThree;
}

export function formatPaise(paise: bigint): string {
  const neg = paise < 0n;
  const abs = neg ? -paise : paise;
  const rupees = abs / 100n;
  const cents = String(abs % 100n).padStart(2, "0");
  return `${neg ? "-" : ""}₹${formatIndianInteger(rupees.toString())}.${cents}`;
}

export function formatInrString(raw: string | null | undefined): string {
  if (!raw) return "—";
  const s = raw.trim();
  const paise = parseScaled(s, 2);
  if (paise === null) return raw;
  return formatPaise(paise);
}

export function formatQty(raw: string, unit: string): string {
  const s = raw.trim();
  const formatted = s.includes(".") ? s.replace(/\.?0+$/, "") : s;
  return `${formatted} ${unit}`;
}

export function formatGstRate(raw: string): string {
  const s = raw.trim();
  return (s.includes(".") ? s.replace(/\.?0+$/, "") : s) + "%";
}

// Exact integer paise / basis-points GST Rule 35 calculator (no float math).
export function computeGstPreview(
  priceInput: string,
  gstRateInput: string,
  priceIsTaxInclusive: boolean,
): GstPreview | null {
  const pricePaise = parseScaled(priceInput, 2);
  const rateBp = parseScaled(gstRateInput || "0", 2);
  if (pricePaise === null || rateBp === null || rateBp < 0n || rateBp > 10000n) {
    return null;
  }

  let basePaise: bigint;
  let finalPaise: bigint;
  let taxPaise: bigint;

  if (priceIsTaxInclusive) {
    finalPaise = pricePaise;
    basePaise = divRoundHalfUp(pricePaise * 10000n, 10000n + rateBp);
    taxPaise = finalPaise - basePaise;
  } else {
    basePaise = pricePaise;
    taxPaise = divRoundHalfUp(pricePaise * rateBp, 10000n);
    finalPaise = basePaise + taxPaise;
  }

  const cgstPaise = taxPaise / 2n;
  const sgstPaise = taxPaise - cgstPaise;

  return {
    basePaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    finalPaise,
    base: formatPaise(basePaise),
    tax: formatPaise(taxPaise),
    cgst: formatPaise(cgstPaise),
    sgst: formatPaise(sgstPaise),
    final: formatPaise(finalPaise),
    inclusive: priceIsTaxInclusive,
  };
}

export function parsePaise(raw: string): bigint | null {
  return parseScaled(raw, 2);
}

export function parseQtyMillis(raw: string): bigint | null {
  return parseScaled(raw, 3);
}

export function paiseToDecimalString(paise: bigint): string {
  const neg = paise < 0n;
  const abs = neg ? -paise : paise;
  return `${neg ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}

export interface BillLineInput {
  unitPrice: string;
  qty: string;
  gstRatePct: string;
  priceIsTaxInclusive: boolean;
}

export interface BillLineCalc {
  rawPaise: bigint;
  discountPaise: bigint;
  basePaise: bigint;
  gstPaise: bigint;
  totalPaise: bigint;
  invalid: boolean;
}

export interface BillTotalsCalc {
  lines: BillLineCalc[];
  subtotalPaise: bigint;
  discountPaise: bigint;
  taxablePaise: bigint;
  gstPaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  grandTotalPaise: bigint;
  discountInvalid: boolean;
}

// Mirrors backend Prisma.Decimal ROUND_HALF_UP billing math exactly using BigInt.
export function computeBillTotals(
  items: BillLineInput[],
  discountInput: string,
): BillTotalsCalc {
  const rawTotals = items.map((item) => {
    const unitPaise = parseScaled(item.unitPrice, 2);
    const qtyMillis = parseScaled(item.qty, 3);
    const rateBp = parseScaled(item.gstRatePct || "0", 2);
    if (
      unitPaise === null ||
      qtyMillis === null ||
      qtyMillis <= 0n ||
      rateBp === null
    ) {
      return { raw: 0n, rateBp: 0n, invalid: true };
    }
    const raw = divRoundHalfUp(unitPaise * qtyMillis, 1000n);
    return { raw, rateBp, invalid: false };
  });

  const subtotalPaise = rawTotals.reduce((acc, l) => acc + l.raw, 0n);
  const discParsed =
    discountInput.trim() === "" ? 0n : parseScaled(discountInput, 2);
  const discountInvalid =
    discParsed === null || discParsed < 0n || discParsed > subtotalPaise;
  const discountPaise = discountInvalid ? 0n : discParsed;

  const discounts = rawTotals.map(() => 0n);
  if (discountPaise > 0n && subtotalPaise > 0n && rawTotals.length > 0) {
    let remaining = discountPaise;
    for (let i = 0; i < rawTotals.length - 1; i++) {
      const share = divRoundHalfUp(
        discountPaise * rawTotals[i].raw,
        subtotalPaise,
      );
      let capped = share < rawTotals[i].raw ? share : rawTotals[i].raw;
      if (capped > remaining) capped = remaining;
      discounts[i] = capped;
      remaining -= capped;
    }
    const lastIdx = rawTotals.length - 1;
    const lastCap =
      remaining < rawTotals[lastIdx].raw ? remaining : rawTotals[lastIdx].raw;
    discounts[lastIdx] = lastCap;
    remaining -= lastCap;
    for (let i = lastIdx - 1; i >= 0 && remaining > 0n; i--) {
      const room = rawTotals[i].raw - discounts[i];
      if (room > 0n) {
        const add = room < remaining ? room : remaining;
        discounts[i] += add;
        remaining -= add;
      }
    }
  }

  let taxablePaise = 0n;
  let gstPaise = 0n;
  let grandTotalPaise = 0n;

  const lines: BillLineCalc[] = items.map((item, i) => {
    const raw = rawTotals[i];
    if (raw.invalid) {
      return {
        rawPaise: 0n,
        discountPaise: 0n,
        basePaise: 0n,
        gstPaise: 0n,
        totalPaise: 0n,
        invalid: true,
      };
    }
    const disc = discounts[i];
    const net = raw.raw - disc;
    let base: bigint;
    let gst: bigint;
    let total: bigint;
    if (item.priceIsTaxInclusive) {
      total = net;
      base = divRoundHalfUp(total * 10000n, 10000n + raw.rateBp);
      gst = total - base;
    } else {
      base = net;
      gst = divRoundHalfUp(base * raw.rateBp, 10000n);
      total = base + gst;
    }
    taxablePaise += base;
    gstPaise += gst;
    grandTotalPaise += total;
    return {
      rawPaise: raw.raw,
      discountPaise: disc,
      basePaise: base,
      gstPaise: gst,
      totalPaise: total,
      invalid: false,
    };
  });

  const cgstPaise = gstPaise / 2n;
  const sgstPaise = gstPaise - cgstPaise;

  return {
    lines,
    subtotalPaise,
    discountPaise,
    taxablePaise,
    gstPaise,
    cgstPaise,
    sgstPaise,
    grandTotalPaise,
    discountInvalid,
  };
}
