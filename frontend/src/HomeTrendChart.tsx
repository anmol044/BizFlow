import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardTrendPoint } from "./api";
import { formatInrString } from "./gst";

type SeriesKey = "netSales" | "cogsAndOpex" | "netProfit" | "operatingCashFlow";

const SERIES_META: Array<{ key: SeriesKey; label: string; color: string }> = [
  { key: "netSales", label: "Net Sales", color: "#5e8b24" },
  { key: "cogsAndOpex", label: "COGS + OpEx", color: "#c97a2c" },
  { key: "netProfit", label: "Net Profit", color: "#2d6a4f" },
  { key: "operatingCashFlow", label: "Operating Cash Flow", color: "#4d6fa9" },
];

export default function HomeTrendChart({
  data,
}: {
  data: DashboardTrendPoint[];
}) {
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({
    netSales: true,
    cogsAndOpex: true,
    netProfit: false,
    operatingCashFlow: true,
  });

  const chartData = data.map((d) => ({
    label: d.label,
    netSales: Number(d.netSales),
    cogsAndOpex: Number(d.cogsAndOpex),
    netProfit: Number(d.netProfit),
    operatingCashFlow: Number(d.operatingCashFlow),
  }));

  return (
    <section aria-labelledby="home-trend-heading">
      <div className="row flex-wrap mb-3" style={{ gap: 8 }}>
        <h2 id="home-trend-heading">Sales vs. Cost &amp; Cash Flow</h2>
        <div className="chip-group" role="group" aria-label="Toggle chart lines">
          {SERIES_META.map((s) => (
            <button
              key={s.key}
              type="button"
              className={`chip chip-sm ${visible[s.key] ? "chip-active" : ""}`}
              onClick={() =>
                setVisible((prev) => ({ ...prev, [s.key]: !prev[s.key] }))
              }
            >
              <span
                aria-hidden
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: s.color,
                  display: "inline-block",
                }}
              />
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {chartData.length === 0 ? (
        <p className="empty-box">No trend data in this date range.</p>
      ) : (
        <div style={{ width: "100%", height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid stroke="#edf1e6" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#616b57" }} />
              <YAxis
                tick={{ fontSize: 11, fill: "#616b57" }}
                tickFormatter={(v: number) =>
                  Math.abs(v) >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`
                }
              />
              <Tooltip
                formatter={(value, name) => [
                  formatInrString(Number(value ?? 0).toFixed(2)),
                  String(name),
                ]}
              />
              {SERIES_META.map((s) =>
                visible[s.key] ? (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2.2}
                    dot={chartData.length <= 14}
                    isAnimationActive={false}
                  />
                ) : null,
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
