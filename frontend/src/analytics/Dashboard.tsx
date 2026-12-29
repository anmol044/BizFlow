import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Wallet, TrendingUp, Receipt, Search, RefreshCw } from "lucide-react";
import { api } from "../inventory/api";
import { Receipt as Bill, type Summary } from "../sales/History";
import type { Snapshot } from "./Activity";
import { money, SalesChart, type Report } from "./Financial";

export default function Dashboard({
  base,
  snapshot,
}: {
  base: string;
  snapshot: Snapshot;
}) {
  const cache = useQueryClient();
  const [period, setPeriod] = useState("week"),
    [search, setSearch] = useState(""),
    [q, find] = useState(""),
    [scope, filter] = useState("all"),
    [invoice, open] = useState(""),
    [page, go] = useState(1);
  const invoices = base + "/invoices";
  const person = useQuery({
    queryKey: ["profile", base],
    queryFn: () => api<{ name: string }>("/auth/me"),
    gcTime: 0,
    retry: false,
  });
  const report = useQuery({
    queryKey: ["financial", base, period],
    queryFn: () => api<Report>(base + "/analytics?period=" + period),
    gcTime: 0,
    retry: false,
    refetchInterval: 60000,
  });
  const history = useQuery({
    queryKey: ["sales", invoices, q, scope, page],
    queryFn: () =>
      api<{ rows: Summary[]; count: number }>(
        invoices + "?" + new URLSearchParams({ q, scope, page: String(page) }),
      ),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  });
  const data = report.error ? undefined : report.data;
  const title = person.data?.name || "Dashboard";
  const { stock } = snapshot;
  function refresh() {
    for (const queryKey of [
      ["financial", base],
      ["activity", base.split("/").pop()],
      ["sales", invoices],
    ])
      void cache.invalidateQueries({ queryKey });
  }
  return (
    <div className="activity home">
      <div className="row home-tools">
        <div className="greeting">
          <small>Welcome back</small>
          <strong>{title}</strong>
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            find(search.trim());
            go(1);
            open("");
          }}
        >
          <input
            aria-label="Search transactions"
            placeholder="Search transactions…"
            type="search"
            maxLength={120}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              if (!e.target.value) {
                find("");
                go(1);
                open("");
              }
            }}
          />
          <button aria-label="Search transactions">
            <Search size={17} />
          </button>
        </form>
        <button aria-label="Refresh dashboard" onClick={refresh}>
          <RefreshCw size={17} />
        </button>
        <Link className="avatar" to="/settings" aria-label="Account settings">
          {title
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase()}
        </Link>
      </div>
      <div className="dashboard">
        <div className="stack">
          {data && (
            <div className="stats">
              {(
                [
                  [Receipt, "Net sales", data.summary.revenue],
                  [TrendingUp, "Gross profit", data.summary.gross],
                  [Wallet, "Pending credit", data.credit],
                ] as const
              ).map(([Icon, label, amount], i) => (
                <section key={label}>
                  <Icon size={18} />
                  <h3>{label}</h3>
                  <strong>{money(amount)}</strong>
                  <div>
                    {i === 2
                      ? snapshot.overdue + " overdue today"
                      : "This " + period}
                  </div>
                </section>
              ))}
            </div>
          )}
          <section>
            <div className="row">
              <h2>Sales report</h2>
              <select
                aria-label="Sales period"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              >
                {["Day", "Week", "Month", "Year"].map((p) => (
                  <option key={p} value={p.toLowerCase()}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            {report.error ? (
              <p role="alert">
                Report unavailable.{" "}
                <button onClick={() => report.refetch()}>Retry</button>
              </p>
            ) : !data ? (
              <p role="status">Loading report…</p>
            ) : (
              <>
                <div className="row my-3">
                  <small>
                    {data.from} – {data.through} IST
                  </small>
                  <small>
                    <i />
                    Net sales　
                    <i className="green" />
                    Gross profit
                  </small>
                </div>
                <SalesChart data={data} />
                <details>
                  <summary>View sales figures</summary>
                  <div className="home-table" tabIndex={0}>
                    <table>
                      <thead>
                        <tr>
                          <th>Period</th>
                          <th>Net sales</th>
                          <th>Gross profit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.series.map((r) => (
                          <tr key={r.date}>
                            <td>{r.date}</td>
                            <td>{money(r.revenue)}</td>
                            <td>{money(r.gross)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </section>
          {invoice ? (
            <div className="sales">
              <button onClick={() => open("")}>← Recent transactions</button>
              <Bill base={invoices} id={invoice} />
            </div>
          ) : (
            <section>
              <div className="row">
                <h2>Recent transactions</h2>
                <select
                  aria-label="Payment status"
                  value={scope}
                  onChange={(e) => {
                    filter(e.target.value);
                    go(1);
                  }}
                >
                  {[
                    "All",
                    "Paid",
                    "Partial",
                    "Credit",
                    "Overdue",
                    "Cancelled",
                  ].map((x) => (
                    <option key={x} value={x.toLowerCase()}>
                      {x}
                    </option>
                  ))}
                </select>
              </div>
              {history.error ? (
                <p role="alert">
                  Invoices unavailable.{" "}
                  <button onClick={() => history.refetch()}>Retry</button>
                </p>
              ) : !history.data ? (
                <p role="status">Loading invoices…</p>
              ) : !history.data.rows.length ? (
                <p role="status">No matching invoices.</p>
              ) : (
                <>
                  <div
                    className="home-table"
                    tabIndex={0}
                    role="region"
                    aria-label="Recent invoices"
                  >
                    <table>
                      <thead>
                        <tr>
                          <th>Invoice</th>
                          <th>Customer</th>
                          <th>Amount</th>
                          <th>Due</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {history.data.rows.map((s) => (
                          <tr key={s.id}>
                            <td>
                              <button onClick={() => open(s.id)}>
                                {s.number}
                              </button>
                            </td>
                            <td>{s.customer || "Walk-in"}</td>
                            <td>{money(s.total)}</td>
                            <td>{money(s.due)}</td>
                            <td>
                              <span
                                className={
                                  s.status === "Partial" ? "Pending" : s.status
                                }
                              >
                                {s.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {history.data.count > 20 && (
                    <div className="row">
                      <button
                        disabled={page === 1}
                        onClick={() => go(page - 1)}
                      >
                        Previous
                      </button>
                      {page}
                      <button
                        disabled={page * 20 >= history.data.count}
                        onClick={() => go(page + 1)}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </div>
        <div className="rail">
          {data && (
            <>
              <section>
                <h2>Top categories</h2>
                {data.categories.length ? (
                  <ul className="bubbles">
                    {data.categories.slice(0, 3).map((c) => (
                      <li
                        key={c.name}
                        title={c.name + " · " + money(c.revenue)}
                      >
                        <strong>{money(c.revenue).replace(/\.00$/, "")}</strong>
                        <span>{c.name}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No sales this {period}.</p>
                )}
                <Link to="/analytics">View category report →</Link>
              </section>
              <section>
                <h2>Business health</h2>
                <div className="gauge">
                  <svg viewBox="0 0 200 110" aria-hidden="true">
                    {["#e5e9df", "#a5c961"].map((color, i) => (
                      <path
                        key={color}
                        d="M10 100 A90 90 0 0 1 190 100"
                        pathLength="100"
                        strokeDasharray={
                          (i ? (data.health ?? 0) : 100) + " 100"
                        }
                        stroke={color}
                        strokeWidth="20"
                        fill="none"
                      />
                    ))}
                  </svg>
                  <div>
                    <strong>{data.health ?? "—"}</strong>
                    {data.health === null ? "Insufficient data" : "out of 100"}
                  </div>
                </div>
                <small>
                  This {period}’s operating margin, current availability and
                  collections
                </small>
              </section>
            </>
          )}
          <section>
            <h2>Inventory status</h2>
            <div className="stock-bar" aria-hidden="true">
              {[stock.healthy, stock.low, stock.out].map((n, i) => (
                <div
                  key={i}
                  style={{
                    flex: n,
                    background: [
                      "var(--lime)",
                      "var(--warning)",
                      "var(--danger)",
                    ][i],
                  }}
                />
              ))}
            </div>
            {["Above minimum", "Low stock", "Out of stock"].map((label, i) => (
              <div className="row my-2" key={label}>
                <span>
                  <i
                    style={{
                      background: [
                        "var(--lime)",
                        "var(--warning)",
                        "var(--danger)",
                      ][i],
                    }}
                  />
                  {label}
                </span>
                <b>{[stock.healthy, stock.low, stock.out][i]}</b>
              </div>
            ))}
            <Link to="/inventory">Manage stock →</Link>
          </section>
        </div>
      </div>
    </div>
  );
}
