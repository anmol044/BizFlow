import { chart, keys, dec, type Account, type Event } from "./ledger.js";
import type { Prisma } from "@prisma/client";
type Amount = Prisma.Decimal;
export function balances(events: Event[], month: string) {
  const zero = () =>
    Object.fromEntries(keys.map((k) => [k, dec()])) as Record<Account, Amount>;
  const cumulative = zero(),
    period = zero(),
    opening = zero();
  const flows = {
    Opening: dec(),
    Operating: dec(),
    Investing: dec(),
    Financing: dec(),
    Adjustments: dec(),
  };
  const journal = [];
  for (const event of events) {
    let check = dec(),
      money = dec();
    const current = event.date.startsWith(month);
    for (const line of event.lines) {
      const k = line.account,
        v = dec(line.value);
      check = check.plus(v);
      if (k === "CASH" || k === "BANK") money = money.plus(v);
      cumulative[k] = cumulative[k].plus(v);
      if (!current) {
        opening[k] = opening[k].plus(v);
        continue;
      }
      period[k] = period[k].plus(v);
      journal.push({
        id: event.id,
        date: event.date,
        kind: event.kind,
        memo: event.memo,
        account: k,
        debit: v.gt(0) ? v.toFixed(2) : "",
        credit: v.lt(0) ? v.negated().toFixed(2) : "",
        balance: cumulative[k].toFixed(2),
      });
    }
    if (!check.isZero()) throw Error("Unbalanced journal " + event.id);
    if (!current) continue;
    const has = (...list: Account[]) =>
      event.lines.some((l) => list.includes(l.account));
    const flow =
      (event.reversedKind ?? event.kind) === "OPENING"
        ? "Opening"
        : has("CAPITAL", "DRAWINGS", "LOAN")
          ? "Financing"
          : has("FIXED")
            ? "Investing"
            : has("RETAINED")
              ? "Adjustments"
              : "Operating";
    flows[flow] = flows[flow].plus(money);
  }
  const sum = (...values: Amount[]) =>
    values.reduce((a, v) => a.plus(v), dec());
  const b = cumulative,
    p = period;
  const group = (kind: string) =>
    sum(...keys.filter((k) => chart[k][2] === kind).map((k) => b[k]));
  const assets = group("Asset"),
    liabilities = group("Liability").negated(),
    earnings = group("Income").plus(group("Expense")).negated(),
    equity = group("Equity").negated().plus(earnings);
  const sales = p.SALES.negated(),
    gross = sales.minus(p.COGS),
    operating = gross.minus(p.EXPENSE).minus(p.DAMAGE).minus(p.ADJUST),
    net = operating.minus(p.INTEREST).minus(p.OTHER);
  const cash = b.CASH.plus(b.BANK),
    initial = opening.CASH.plus(opening.BANK);
  const current = assets.minus(b.FIXED),
    short = liabilities.plus(b.LOAN);
  const avg = (k: Account) => b[k].plus(opening[k]).div(2);
  const debit = sum(...keys.map((k) => b[k]).filter((v) => v.gt(0)));
  const credit = sum(...keys.map((k) => b[k]).filter((v) => v.lt(0))).negated();
  if (
    !debit.eq(credit) ||
    !assets.eq(liabilities.plus(equity)) ||
    !initial.plus(sum(...Object.values(flows))).eq(cash)
  )
    throw Error("Statement reconciliation failed");
  const asRows = (list: [string, Amount][]) =>
    list.map(([name, value]) => [name, value.toFixed(2)]);
  const account = (k: Account) => chart[k][0] + " · " + chart[k][1];
  const trial = keys.map((k) => [
    account(k),
    chart[k][2],
    b[k].gt(0) ? b[k].toFixed(2) : "0.00",
    b[k].lt(0) ? b[k].negated().toFixed(2) : "0.00",
  ]);
  trial.push(["Totals", "", debit.toFixed(2), credit.toFixed(2)]);
  const statement = asRows([
    ["Net sales", sales],
    ["Cost of goods sold", p.COGS],
    ["Gross profit", gross],
    ["Operating expenses", p.EXPENSE],
    ["Damaged returns", p.DAMAGE],
    ["Inventory adjustments", p.ADJUST],
    ["Operating profit", operating],
    ["Other income", p.OTHER.negated()],
    ["Interest", p.INTEREST],
    ["Net result before income tax", net],
  ]);
  const balance = asRows([
    ["Cash", b.CASH],
    ["Bank and digital", b.BANK],
    ["Receivables", b.AR],
    ["Inventory", b.STOCK],
    ["Exchange clearing", b.EXCHANGE],
    ["Fixed assets", b.FIXED],
    ["Total assets", assets],
    ["Payables", b.AP.negated()],
    ["Customer advances", b.ADVANCE.negated()],
    ["Tax payable", b.TAX.negated()],
    ["Borrowings", b.LOAN.negated()],
    ["Total liabilities", liabilities],
    ["Capital", b.CAPITAL.negated()],
    ["Drawings (deduction)", b.DRAWINGS.negated()],
    ["Opening retained earnings", b.RETAINED.negated()],
    ["Accumulated result", earnings],
    ["Total equity", equity],
    ["Liabilities and equity", liabilities.plus(equity)],
  ]);
  const cashflow = asRows([
    ["Balance brought forward", initial],
    ["Opening entries", flows.Opening],
    ["Operating", flows.Operating],
    ["Investing", flows.Investing],
    ["Financing", flows.Financing],
    ["Other adjustments", flows.Adjustments],
    ["Closing cash and bank", cash],
  ]);
  const metric = (label: string, n: Amount, d: Amount, percent = false) => [
    label,
    d.gt(0)
      ? n
          .times(percent ? 100 : 1)
          .div(d)
          .toFixed(2) + (percent ? "%" : "×")
      : "—",
  ];
  const ratios = [
    metric("Gross margin", gross, sales, true),
    metric("Operating margin", operating, sales, true),
    metric("Net margin before income tax", net, sales, true),
    metric("Current ratio", current, short),
    metric("Quick ratio", cash.plus(b.AR), short),
    metric("Cash ratio", cash, short),
    metric("Inventory turnover", p.COGS, avg("STOCK")),
    metric("Receivables turnover (all sales)", sales, avg("AR")),
    metric("Liabilities to equity", liabilities, equity),
    metric("Debt to equity", b.LOAN.negated(), equity),
    metric("Liabilities to assets", liabilities, assets, true),
    metric("Return on closing assets", net, assets, true),
    metric("Return on closing equity", net, equity, true),
    metric("Asset turnover", sales, assets),
    metric("Expense share", p.EXPENSE, sales, true),
    ["Working capital (INR)", current.minus(short).toFixed(2)],
  ];
  return {
    journal,
    trial,
    statement,
    balance,
    cashflow,
    ratios,
    net: net.toFixed(2),
    cash: cash.toFixed(2),
    inventory: b.STOCK.toFixed(2),
    ar: b.AR.toFixed(2),
    ap: b.AP.negated().toFixed(2),
    advance: b.ADVANCE.negated().toFixed(2),
    exchange: b.EXCHANGE.toFixed(2),
    accounts: keys.map((k) => ({
      key: k,
      name: account(k),
      type: chart[k][2],
      opening: opening[k].toFixed(2),
      closing: b[k].toFixed(2),
    })),
  };
}
