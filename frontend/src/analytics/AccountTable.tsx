import { useState } from "react";
import Papa from "papaparse";
import { price } from "../sales/draft";
import { Pager } from "../operations/common";
import "./accounting.css";

export type Sheet = {
  title: string;
  headers: string[];
  rows: string[][];
  currency: number[];
};
export function inr(value: string) {
  return value.startsWith("-") ? "−" + price(value.slice(1)) : price(value);
}
export function statementCsv(sheet: Sheet) {
  return Papa.unparse(
    {
      fields: sheet.headers,
      data: sheet.rows.map((row) =>
        row.map((v, i) => {
          if (sheet.currency.includes(i) && /^-?\d+\.\d{2}$/.test(v)) return v;
          return /^\s*[=+@\-\t\r]/.test(v) ? "'" + v : v;
        }),
      ),
    },
    { quotes: true },
  );
}
export function downloadStatement(sheet: Sheet, month: string) {
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", statementCsv(sheet)], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download =
    sheet.title.replace(/[^a-z0-9]+/gi, "-") + "-" + month + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function AccountTable({
  sheet,
  month,
}: {
  sheet: Sheet;
  month: string;
}) {
  const [page, go] = useState(1);
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(sheet.rows.length / 25)),
  );
  return (
    <section className="account-sheet">
      <div className="row">
        <h2>{sheet.title}</h2>
        <button
          disabled={!sheet.rows.length}
          onClick={() => downloadStatement(sheet, month)}
        >
          Export CSV
        </button>
      </div>
      {sheet.rows.length ? (
        <>
          <div
            className="account-scroll"
            tabIndex={0}
            role="region"
            aria-label={sheet.title}
          >
            <table>
              <caption>
                {month} · {sheet.rows.length} rows · INR
              </caption>
              <thead>
                <tr>
                  {sheet.headers.map((h, i) => (
                    <th
                      scope="col"
                      key={h}
                      className={sheet.currency.includes(i) ? "numeric" : ""}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sheet.rows
                  .slice((current - 1) * 25, current * 25)
                  .map((row, index) => (
                    <tr key={index}>
                      {row.map((v, i) => (
                        <td
                          key={i}
                          className={
                            sheet.currency.includes(i) ? "numeric" : ""
                          }
                        >
                          {sheet.currency.includes(i) && v ? inr(v) : v}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Pager page={current} count={sheet.rows.length} size={25} go={go} />
        </>
      ) : (
        <p>No entries for this selection.</p>
      )}
    </section>
  );
}
