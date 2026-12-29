import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from "recharts";
import { api } from "../inventory/api";
import { inr, downloadStatement, AccountTable } from "./AccountTable";
type Totals = {
  revenue: string;
  cost: string;
  gross: string;
  expenses: string;
  operating: string;
  margin: string | null;
  discount: string;
};
type Row = Totals & { name: string; unit?: string; quantity?: string };
type Forecast = {
  name: string;
  unit: string;
  stock: string;
  sold: string;
  lead: number | null;
  observed: number;
  daily: string | null;
  remaining: string | null;
  point: string | null;
  pending: string;
  idle: boolean;
  slow: boolean;
  value: string;
};
export type Report = {
  generatedAt: string;
  from: string;
  through: string;
  summary: Totals;
  series: (Totals & { date: string })[];
  credit: string;
  overdue: string;
  valuation: string;
  loss: string;
  damage: string;
  tied: string;
  ranking: Row[];
  categories: Row[];
  forecasts: Forecast[];
  health: number | null;
  scores: {
    profitability: number;
    availability: number;
    collections: number;
  } | null;
  notes: {
    reason: string;
    priority: string;
    path: string;
    action: string;
    evidence: string;
  }[];
};
export const money = inr;
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
function Cards({ items }: { items: string[][] }) {
  return (
    <div className="money-grid">
      {items.map(([name, value]) => (
        <div key={name}>
          <small>{name}</small>
          <strong>{money(value)}</strong>
        </div>
      ))}
    </div>
  );
}
export default function Financial({
  base,
  page,
  days,
}: {
  base: string;
  page: string;
  days: string;
}) {
  const [period, choose] = useState("month"),
    [date, select] = useState(""),
    [margin, setMargin] = useState("15");
  const validMargin =
    /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(margin) && Number(margin) <= 100;
  const params = new URLSearchParams({
    period,
    days,
    margin,
    ...(date ? { date } : {}),
  });
  const {
    data: result,
    error,
    refetch,
  } = useQuery({
    queryKey: ["financial", base, params.toString()],
    queryFn: () => api<Report>(base + "/analytics?" + params),
    enabled: validMargin,
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  const data = error || !validMargin ? undefined : result;
  const insights = page === "insights",
    full = page === "analytics";
  return (
    <div className="financial">
      <section>
        <div className="row">
          <h2>{insights ? "Review thresholds" : "Financial report"}</h2>
          <div className="controls">
            <label>
              Period
              <select value={period} onChange={(e) => choose(e.target.value)}>
                {["day", "week", "month", "year"].map((p) => (
                  <option key={p} value={p}>
                    {p[0].toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Date in period
              <input
                type="date"
                min="1900-01-01"
                max={today()}
                value={date || today()}
                onChange={(e) => select(e.target.value)}
              />
            </label>
            {insights && (
              <label>
                Low margin (%)
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  aria-invalid={!validMargin}
                  value={margin}
                  onChange={(e) => setMargin(e.target.value)}
                />
              </label>
            )}
          </div>
        </div>
        {!validMargin ? (
          <p role="alert">Enter a margin from 0 to 100.</p>
        ) : error ? (
          <p role="alert">
            {error.message} <button onClick={() => refetch()}>Retry</button>
          </p>
        ) : !data ? (
          <p role="status">Calculating…</p>
        ) : (
          <>
            <small>
              {data.from} – {data.through} · IST ·{" "}
              {date ? "Selected calendar period" : "Current period"}
            </small>
            {insights ? (
              <>
                <Cards
                  items={[
                    ["Gross loss on negative lines", data.loss],
                    ["Discounts granted", data.summary.discount],
                    ["Damage / expiry estimate", data.damage],
                  ]}
                />
                <p>
                  Discounts already reduce revenue. Damage estimates use
                  adjustment notes and current cost. These figures overlap and
                  should not be added.
                </p>
                <Cards
                  items={[
                    ["Tied-up stock today", data.tied],
                    ["Overdue today", data.overdue],
                  ]}
                />
                <small>
                  Stock and overdue balances represent exposure, not realized
                  losses.
                </small>
              </>
            ) : (
              <>
                <Cards
                  items={[
                    ["Net sales", data.summary.revenue],
                    ["Gross profit", data.summary.gross],
                    ["Estimated operating profit", data.summary.operating],
                    ["Cost of goods sold", data.summary.cost],
                    ["Operating expenses", data.summary.expenses],
                    ["Discounts", data.summary.discount],
                  ]}
                />
                <small>
                  Net sales exclude tax and cancelled invoices. Gross margin{" "}
                  {data.summary.margin === null
                    ? "unavailable"
                    : data.summary.margin + "%"}
                </small>
                <div className="row mt-4">
                  <b>Sales and gross profit</b>
                  <small>
                    <i />
                    Net sales　
                    <i className="green" />
                    Gross profit
                  </small>
                </div>
                <SalesChart data={data} />
                <h3>Current balances · all dates</h3>
                <Cards
                  items={[
                    ["Inventory value", data.valuation],
                    ["Outstanding credit", data.credit],
                    ["Overdue credit", data.overdue],
                  ]}
                />
              </>
            )}
          </>
        )}
      </section>
      {data && !insights && (
        <section>
          <div className="row">
            <h2>Business health estimate</h2>
            <b>
              {data.health === null
                ? "Insufficient data"
                : data.health + " / 100"}
            </b>
          </div>
          {data.scores ? (
            <>
              <div className="health-track">
                <div style={{ width: data.health + "%" }} />
              </div>
              <p>
                Operating margin {data.scores.profitability.toFixed(1)}% · Above
                minimum {data.scores.availability.toFixed(1)}% · Credit not
                overdue {data.scores.collections.toFixed(1)}%
              </p>
              <small>
                Equal weights. Uses selected-period operating margin capped at
                0–100%, current stock and current credit. No outstanding credit
                scores 100% for collections.
              </small>
            </>
          ) : (
            <p>Requires net sales in the period and an active catalog.</p>
          )}
        </section>
      )}
      {data && full && (
        <>
          <AccountTable
            month={data.from + " to " + data.through}
            sheet={{
              title: "Operating profit statement",
              headers: ["Line", "Amount (INR)"],
              currency: [1],
              rows: [
                ["Net sales excluding tax", data.summary.revenue],
                ["Cost of goods sold", data.summary.cost],
                ["Gross profit", data.summary.gross],
                ["Posted operating expenses", data.summary.expenses],
                ["Estimated operating profit", data.summary.operating],
              ],
            }}
          />
          <Ranking
            range={data.from + "_" + data.through}
            title="Top products by net sales"
            rows={data.ranking}
          />
          <Ranking
            range={data.from + "_" + data.through}
            title="Sales by current category"
            rows={data.categories}
          />
          <Ranking
            range={data.from + "_" + data.through}
            title={period === "year" ? "Monthly breakdown" : "Daily breakdown"}
            rows={data.series.map((x) => ({ ...x, name: x.date }))}
            expense
          />
        </>
      )}
      {data && insights && (
        <>
          <section>
            <h2>Recommended actions</h2>
            <small>
              Generated{" "}
              {new Date(data.generatedAt).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST · Discounts flagged at 20% or more of pre-discount sales.
            </small>
            {!data.notes.length && <p>No alerts at these thresholds.</p>}
            {data.notes.map((n, i) => (
              <article className="py-4 border-b border-[#e3e8dc]" key={i}>
                <div className="row">
                  <b>{n.reason}</b>
                  <span
                    className={n.priority === "High" ? "Credit" : "Pending"}
                  >
                    {n.priority} priority
                  </span>
                </div>
                <p className="my-2">{n.evidence}</p>
                <Link to={n.path} className="underline">
                  {n.action} ↗
                </Link>
              </article>
            ))}
          </section>
          <section>
            <h2>Stock forecast · estimates</h2>
            <p>
              Trailing 30 days, or available history after seven days. Reorder
              point uses the last received supplier’s lead time plus minimum
              stock. Pending quantities are separate.
            </p>
            <small>
              Inactive means no sales in {days} days. Slow means at least {days}{" "}
              estimated days of supply. A dash indicates missing data or no
              demand.
            </small>
            {!data.forecasts.length ? (
              <p>No active products.</p>
            ) : (
              <div className="overflow-auto" tabIndex={0}>
                <table>
                  <thead>
                    <tr>
                      {[
                        "Product",
                        "Stock",
                        "Units/day",
                        "Days left",
                        "Lead days",
                        "Reorder at",
                        "Pending",
                        "Stock value",
                      ].map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.forecasts.map((f) => (
                      <tr key={f.name}>
                        <td>
                          {f.name}
                          <br />
                          <small>
                            {f.idle
                              ? "Inactive"
                              : f.slow
                                ? "Slow"
                                : f.daily === null
                                  ? "Insufficient history"
                                  : Number(f.sold) === 0
                                    ? "No demand"
                                    : f.observed + " days observed"}
                          </small>
                        </td>
                        <td>
                          {f.stock} {f.unit}
                        </td>
                        <td>{f.daily ?? "—"}</td>
                        <td>{f.remaining ?? "—"}</td>
                        <td>{f.lead ?? "—"}</td>
                        <td>{f.point ?? "—"}</td>
                        <td>{f.pending}</td>
                        <td>{money(f.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
function Ranking({
  range,
  title,
  rows,
  expense = false,
}: {
  title: string;
  range: string;
  rows: Row[];
  expense?: boolean;
}) {
  return (
    <section>
      <div className="row">
        <h2>{title}</h2>
        {rows.length > 0 && (
          <button
            aria-label={"Export " + title + " CSV"}
            onClick={() =>
              downloadStatement(
                {
                  title,
                  headers: [
                    expense ? "Date" : "Name",
                    "Net sales INR",
                    "Cost INR",
                    "Gross profit INR",
                    "Margin %",
                    "Discounts INR",
                    ...(expense
                      ? ["Expenses INR", "Estimated operating profit INR"]
                      : ["Units", "Unit"]),
                  ],
                  currency: expense ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5],
                  rows: rows.map((r) => [
                    r.name,
                    r.revenue,
                    r.cost,
                    r.gross,
                    r.margin ?? "",
                    r.discount,
                    ...(expense
                      ? [r.expenses, r.operating]
                      : [r.quantity ?? "", r.unit ?? ""]),
                  ]),
                },
                range,
              )
            }
          >
            Export CSV
          </button>
        )}
      </div>
      {!rows.length ? (
        <p>No activity for this period.</p>
      ) : (
        <div className="overflow-auto" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>{expense ? "Date" : "Name"}</th>
                <th>Net sales</th>
                <th>Gross profit</th>
                <th>Margin</th>
                {expense && (
                  <>
                    <th>Expenses</th>
                    <th>Est. operating profit</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    {r.name}
                    {r.unit && (
                      <small>
                        {" "}
                        · {r.quantity} {r.unit}
                      </small>
                    )}
                  </td>
                  <td>{money(r.revenue)}</td>
                  <td>{money(r.gross)}</td>
                  <td>{r.margin === null ? "—" : r.margin + "%"}</td>
                  {expense && (
                    <>
                      <td>{money(r.expenses)}</td>
                      <td>{money(r.operating)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function SalesChart({ data }: { data: Report }) {
  return (
    <>
      {" "}
      {data.series.some((x) => Number(x.revenue) || Number(x.gross)) ? (
        <ResponsiveContainer width="100%" height={230}>
          <BarChart
            data={data.series.map((x) => ({
              label: x.date.slice(5),
              exactRevenue: x.revenue,
              exactProfit: x.gross,
              Revenue: Number(x.revenue),
              Profit: Number(x.gross),
            }))}
          >
            <CartesianGrid strokeDasharray="4 4" vertical={false} />
            <XAxis dataKey="label" fontSize={11} />
            <YAxis
              width={75}
              tickFormatter={(v) =>
                "₹" +
                new Intl.NumberFormat("en-IN", {
                  notation: "compact",
                }).format(v)
              }
              fontSize={11}
            />
            <ReferenceLine y={0} stroke="#647052" />
            <Tooltip
              formatter={(_value, _name, item) =>
                money(
                  item.dataKey === "Revenue"
                    ? item.payload.exactRevenue
                    : item.payload.exactProfit,
                )
              }
            />
            <Bar
              dataKey="Revenue"
              name="Net sales"
              fill="#9294ce"
              isAnimationActive={false}
              radius={[5, 5, 0, 0]}
              maxBarSize={70}
            />
            <Bar
              dataKey="Profit"
              name="Gross profit"
              fill="#a5c961"
              isAnimationActive={false}
              radius={[5, 5, 0, 0]}
              maxBarSize={70}
            />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <p className="py-4">No sales to chart for this period.</p>
      )}
    </>
  );
}
