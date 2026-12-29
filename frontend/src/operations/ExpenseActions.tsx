import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import Papa from "papaparse";
import { api } from "../inventory/api";
import { price } from "../sales/draft";
import { useRead, useSave } from "./common";
type Person = { name: string } | null;
export type Expense = {
  id: string;
  date: string;
  categoryId: string;
  category: { name: string };
  subcategory: string | null;
  amount: string;
  description: string;
  method: string;
  status: string;
  actor: Person;
  reviewer: Person;
  voider: Person;
  reviewReason: string | null;
  voidReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  voidedAt: string | null;
  hasReceipt: boolean;
  cadence: string | null;
  nextDate: string | null;
  templateId: string | null;
};
export type Report = {
  pending: number;
  firstPending?: string;
  count: number;
  total: string;
  cash: string;
  digital: string;
  daily: { date: string; total: string }[];
  categories: { id: string; name: string; total: string }[];
  rows: Expense[];
};
export function expenseCsv(rows: Expense[]) {
  return Papa.unparse(
    {
      fields: [
        "ID",
        "Date",
        "Category",
        "Subcategory",
        "Description",
        "Method",
        "Amount INR",
        "Status",
        "Posted INR",
        "Submitted by",
        "Reviewer",
        "Review reason",
        "Voided by",
        "Void reason",
        "Receipt",
        "Template",
      ],
      data: rows.map((r) => [
        r.id,
        r.date.slice(0, 10),
        r.category.name,
        r.subcategory ?? "",
        r.description,
        r.method,
        r.amount,
        r.status,
        r.status === "POSTED" ? r.amount : "0.00",
        r.actor?.name ?? "",
        r.reviewer?.name ?? "",
        r.reviewReason ?? "",
        r.voider?.name ?? "",
        r.voidReason ?? "",
        r.hasReceipt ? "Yes" : "No",
        r.templateId ?? "",
      ]),
    },
    { quotes: true, escapeFormulae: /^\s*[=+@\-\t\r]/ },
  );
}
export function ExportExpenses({ url, month }: { url: string; month: string }) {
  const download = useMutation({
    mutationFn: async () => {
      const report = await api<Report>(url + "&export=csv");
      const link = document.createElement("a");
      const href = URL.createObjectURL(
        new Blob(["\uFEFF", expenseCsv(report.rows)], {
          type: "text/csv;charset=utf-8",
        }),
      );
      link.href = href;
      link.download = "expenses-" + month + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    },
  });
  return (
    <div>
      <button disabled={download.isPending} onClick={() => download.mutate()}>
        Export filtered CSV
      </button>
      {download.error && <p role="alert">{download.error.message}</p>}
    </div>
  );
}
function Receipt({ path }: { path: string }) {
  const [open, toggle] = useState(false);
  const { data, error } = useRead<{ image: string }>(path + "/receipt", open);
  return (
    <div>
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        {open ? "Hide receipt" : "View receipt"}
      </button>
      {open &&
        (error ? (
          <p role="alert">{error.message}</p>
        ) : data ? (
          <img
            className="expense-photo"
            src={data.image}
            alt="Attached expense receipt"
          />
        ) : (
          <p role="status">Loading receipt…</p>
        ))}
    </div>
  );
}
const stamp = (d: string) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
export function ExpenseRow({
  row: r,
  role,
  path,
  repeat,
}: {
  row: Expense;
  role: string;
  path: string;
  repeat?: () => void;
}) {
  const url = path + "/" + r.id;
  const save = useSave(url + "/decision", () => {});
  const pending = r.status === "PENDING" && role !== "EMPLOYEE";
  const voidable = r.status === "POSTED" && role === "OWNER";
  return (
    <article className="record">
      <div className="row">
        <b>{r.description}</b>
        <b>{price(r.amount)}</b>
      </div>
      <small>
        {r.date.slice(0, 10)} · {r.category?.name}
        {r.subcategory && " / " + r.subcategory} · {r.method} · {r.status}
      </small>
      <small>
        {r.actor?.name ?? "Earlier entry"} · {stamp(r.createdAt)} IST{" "}
        {r.templateId && " · Recurring entry"}
      </small>
      {r.reviewer && (
        <small>
          Reviewed by {r.reviewer.name} · {r.reviewedAt && stamp(r.reviewedAt)}{" "}
          IST {r.reviewReason && " · " + r.reviewReason}
        </small>
      )}
      {r.voider && (
        <small>
          Voided by {r.voider.name} · {r.voidedAt && stamp(r.voidedAt)} IST ·{" "}
          {r.voidReason}
        </small>
      )}
      <div className="row">
        {r.hasReceipt && <Receipt path={url} />}
        <button disabled={!repeat} onClick={repeat}>
          Use as template
        </button>
      </div>
      {(pending || voidable) && (
        <details key={r.status}>
          <summary>{pending ? "Review request" : "Void expense"}</summary>
          {pending && (
            <button
              className="primary"
              disabled={save.isPending}
              onClick={() => save.mutate({ status: "POSTED" })}
            >
              Approve and post
            </button>
          )}
          {voidable && (
            <p>
              This removes the entry from posted totals, retains its history and
              stops any schedule on this entry.
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({
                status: pending ? "REJECTED" : "VOID",
                reason: new FormData(e.currentTarget).get("reason"),
              });
            }}
          >
            <label>
              {pending ? "Rejection reason" : "Void reason"}
              <input required name="reason" maxLength={300} />
            </label>
            <button disabled={save.isPending}>
              {pending ? "Reject request" : "Confirm void"}
            </button>
          </form>
          {save.error && <p role="alert">{save.error.message}</p>}
        </details>
      )}
    </article>
  );
}
function Schedule({
  r,
  path,
  today,
}: {
  r: Expense;
  path: string;
  today: string;
}) {
  const save = useSave(path + "/" + r.id + "/schedule", () => {});
  const due = r.nextDate!.slice(0, 10);
  return (
    <div className="record">
      <b>
        {r.description} · {price(r.amount)}
      </b>
      <small>
        {r.category.name} · {r.method} · {r.cadence} · Due {due}
      </small>
      <div className="row">
        <button
          disabled={save.isPending || due > today}
          onClick={() => save.mutate({ due, action: "CONFIRM" })}
        >
          Confirm expense for {due}
        </button>
        <details>
          <summary>Stop schedule</summary>
          <button
            disabled={save.isPending}
            onClick={() => save.mutate({ due, action: "STOP" })}
          >
            Confirm stop
          </button>
        </details>
      </div>
      {save.error && <p role="alert">{save.error.message}</p>}
    </div>
  );
}
export function Schedules({ path, today }: { path: string; today: string }) {
  const { data, error } = useRead<Expense[]>(path + "/recurring");
  return (
    <details className="record">
      <summary>
        Recurring expenses ·{" "}
        {data?.filter((r) => r.nextDate!.slice(0, 10) <= today).length ?? 0} due
      </summary>
      <p>
        Confirm each due entry to post it. Receipts are never copied. Stopping
        keeps earlier entries.
      </p>
      {error && <p role="alert">{error.message}</p>}
      {data?.map((r) => (
        <Schedule key={r.id + r.nextDate} r={r} path={path} today={today} />
      ))}
    </details>
  );
}
