import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Package, Receipt, Clock, ArrowUpRight } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import Workspace from "../inventory/Workspace";
import { api } from "../inventory/api";
import { History, Receipt as Invoice } from "../sales/History";
import "../sales/sales.css";
import "./activity.css";
import Dashboard from "./Dashboard";
import Financial from "./Financial";
const titles = {
  dashboard: "Dashboard",
  analytics: "Analytics",
  insights: "Smart Insights",
};
type Page = keyof typeof titles;
export type Snapshot = {
  financialAccess?: boolean;
  generatedAt: string;
  days: number;
  trend: { date: string; issued: number; cancelled: number }[];
  outstanding: number;
  overdue: number;
  stock: { total: number; healthy: number; low: number; out: number };
  categories: { name: string; count: number }[];
  notes: {
    id: string;
    reason: string;
    evidence: string;
    priority: string;
    action: string;
    path: string;
  }[];
};
export default function Activity({ page }: { page: Page }) {
  return (
    <Workspace title={titles[page]}>
      {(id) => <Board key={id} id={id} page={page} />}
    </Workspace>
  );
}
function Board({ id, page }: { id: string; page: Page }) {
  const [days, select] = useState("30"),
    [invoice, open] = useState("");
  const base = "/businesses/" + id;
  const cache = useQueryClient();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["activity", id, days],
    queryFn: () => api<Snapshot>(base + "/activity?days=" + days),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  });
  if (error)
    return (
      <section role="alert">
        Couldn’t load activity. <button onClick={() => refetch()}>Retry</button>
      </section>
    );
  if (!data) return <section role="status">Loading business activity…</section>;
  if (page === "dashboard" && data.financialAccess)
    return <Dashboard base={base} snapshot={data} />;
  const count = data.trend.reduce((sum, row) => sum + row.issued, 0);
  const insights = page === "insights";
  return (
    <div className="activity">
      <div className="row mb-4">
        <small>
          Updated{" "}
          {new Date(data.generatedAt).toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
          })}{" "}
          IST
        </small>
        {insights && (
          <label>
            Inactivity window
            <select value={days} onChange={(e) => select(e.target.value)}>
              {[30, 60, 90].map((n) => (
                <option key={n} value={n}>
                  {n} days
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          disabled={isFetching}
          onClick={() => {
            void refetch();
            void cache.invalidateQueries({ queryKey: ["financial", base] });
            void cache.invalidateQueries({
              queryKey: ["sales", base + "/invoices"],
            });
          }}
        >
          Refresh
        </button>
      </div>
      {!insights && (
        <div className="stats">
          {(
            [
              [
                Receipt,
                "Invoices · last 7 days",
                count,
                "Excludes cancellations",
              ],
              [
                Clock,
                "Unpaid invoices",
                data.outstanding,
                data.overdue + " overdue",
              ],
              [
                Package,
                "Active products",
                data.stock.total,
                data.stock.low + " low · " + data.stock.out + " sold out",
              ],
            ] as const
          ).map(([Icon, title, value, note]) => (
            <section key={title}>
              <Icon size={19} />
              <h3>{title}</h3>
              <strong>{value}</strong>
              <div>{note}</div>
            </section>
          ))}
        </div>
      )}
      {data.financialAccess && (
        <Financial base={base} page={page} days={days} />
      )}
      <div
        className={
          insights && data.financialAccess ? "insight-summary" : "dashboard"
        }
      >
        <div className="stack">
          {!insights && (
            <section>
              <div className="row">
                <h2>Invoice activity</h2>
                <small>Last 7 days · IST</small>
              </div>
              <small>
                <i />
                Active　
                <i className="green" />
                Cancelled · by issue date
              </small>
              {data.trend.some((d) => d.issued + d.cancelled > 0) ? (
                <ResponsiveContainer width="100%" height={210}>
                  <BarChart data={data.trend}>
                    <CartesianGrid vertical={false} strokeDasharray="4 4" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(s) => s.slice(5)}
                      fontSize={11}
                    />
                    <YAxis allowDecimals={false} width={36} />
                    <Tooltip />
                    <Bar
                      dataKey="issued"
                      name="Active"
                      fill="#9294ce"
                      radius={[5, 5, 0, 0]}
                    />
                    <Bar
                      dataKey="cancelled"
                      name="Cancelled"
                      fill="#a5c961"
                      radius={[5, 5, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="py-5">
                  No invoices issued in the past seven days.
                </p>
              )}
            </section>
          )}
          {page === "dashboard" ? (
            <div className="sales">
              {invoice ? (
                <>
                  <button onClick={() => open("")}>← All invoices</button>
                  <Invoice base={base + "/invoices"} id={invoice} />
                </>
              ) : (
                <History base={base + "/invoices"} open={open} />
              )}
            </div>
          ) : !data.financialAccess ? (
            <Recommendations data={data} />
          ) : null}
        </div>
        <div className="rail">
          <Availability data={data} />
          {page === "dashboard" && (
            <section>
              <Link to="/insights" className="row">
                <h2>Smart Insights</h2>
                <ArrowUpRight size={18} />
              </Link>
              <p>Review stock and collection alerts</p>
            </section>
          )}
          <section>
            <h2>Products by category</h2>
            {!data.categories.length ? (
              <p>No active products.</p>
            ) : (
              data.categories.map((c) => (
                <div key={c.name} className="my-3">
                  <div className="row">
                    <span>{c.name}</span>
                    <b>{c.count}</b>
                  </div>
                  <div
                    className="mt-1 rounded-full h-2 bg-[#9294ce]"
                    style={{ width: (100 * c.count) / data.stock.total + "%" }}
                  />
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
export function Availability({ data }: { data: Snapshot }) {
  const { total, healthy, low, out } = data.stock;
  const pct = total ? Math.round((healthy / total) * 100) : 0;
  return (
    <section>
      <Link className="row" to="/inventory">
        <h2>Inventory status</h2>
        <ArrowUpRight size={18} />
      </Link>
      <div className="gauge">
        <svg viewBox="0 0 200 104" aria-hidden>
          <path
            d="M10 100 A90 90 0 0 1 190 100"
            stroke="#e5e9df"
            strokeWidth="20"
            fill="none"
          />
          <path
            d="M10 100 A90 90 0 0 1 190 100"
            stroke="#a5c961"
            strokeWidth="20"
            fill="none"
            pathLength="100"
            strokeDasharray={pct + " 100"}
          />
        </svg>
        <div>
          <strong>{total ? pct + "%" : "—"}</strong>Above minimum
        </div>
      </div>
      {[
        ["Above minimum", healthy, "#a5c961"],
        ["Low stock", low, "#e7b95f"],
        ["Out of stock", out, "#e98585"],
      ].map(([title, value, color]) => (
        <div key={title} className="row my-2">
          <span>
            <i style={{ background: color }} />
            {title}
          </span>
          <b>{value}</b>
        </div>
      ))}
    </section>
  );
}
export function Recommendations({ data }: { data: Snapshot }) {
  return (
    <section>
      <h2>Recommended actions</h2>
      <small>Inactivity window · {data.days} days</small>
      {!data.notes.length && (
        <p>No stock or collection alerts for this business.</p>
      )}
      {data.notes.map((n) => (
        <article key={n.id} className="py-4 border-b border-[#e3e8dc]">
          <div className="row">
            <b>{n.reason}</b>
            <span className={n.priority === "High" ? "Credit" : "Pending"}>
              {n.priority} priority
            </span>
          </div>
          <p className="my-2">{n.evidence}</p>
          <div className="row">
            <Link className="underline" to={n.path}>
              {n.action} ↗
            </Link>
            <small>
              {new Date(data.generatedAt).toLocaleDateString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}
            </small>
          </div>
        </article>
      ))}
    </section>
  );
}
