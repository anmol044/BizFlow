import {
  ExpenseRow,
  Schedules,
  ExportExpenses,
  type Report,
  type Expense,
} from "./ExpenseActions";
import { useState } from "react";
import Workspace from "../inventory/Workspace";
import { price } from "../sales/draft";
import { Orders } from "./Orders";
import { Pager, useRead, useSave } from "./common";
import "./operations.css";
const titles = {
  expenses: "Expenses",
  suppliers: "Suppliers",
  purchases: "Purchases",
};
export default function Operations({ page }: { page: keyof typeof titles }) {
  return (
    <Workspace title={titles[page]}>
      {(id) =>
        page === "expenses" ? (
          <Expenses base={"/businesses/" + id} />
        ) : (
          <Orders base={"/businesses/" + id} directory={page === "suppliers"} />
        )
      }
    </Workspace>
  );
}
function readReceipt(file: File) {
  return new Promise<string>((resolve, reject) => {
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 1048576)
      return reject(new Error("Choose a JPEG or PNG up to 1 MiB."));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Unable to read receipt."));
    reader.readAsDataURL(file);
  });
}
const methods = ["CASH", "UPI", "CARD", "BANK"];
function Entry({
  path,
  personal,
  categories,
  initial,
  today,
  done,
}: {
  path: string;
  personal: boolean;
  categories: Report["categories"];
  initial?: Expense;
  today: string;
  done: (date?: string) => void;
}) {
  const [key] = useState(() => crypto.randomUUID());
  const [reading, busy] = useState(false),
    [problem, warn] = useState("");
  const save = useSave(path, () => {});
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const file = f.get("receipt");
        f.delete("receipt");
        const input = Object.fromEntries(
          [...f.entries()].filter(([, value]) => value !== ""),
        );
        warn("");
        busy(true);
        try {
          const receipt =
            file instanceof File && file.size
              ? await readReceipt(file)
              : undefined;
          await save.mutateAsync({ ...input, receipt, requestId: key });
          done(String(input.date));
        } catch (error) {
          warn(
            error instanceof Error
              ? error.message
              : "Unable to record expense.",
          );
        } finally {
          busy(false);
        }
      }}
    >
      <div className="fields">
        <label>
          Category · choose or create
          <input
            required
            maxLength={80}
            name="category"
            list="expense-types"
            defaultValue={initial?.category?.name}
          />
          <datalist id="expense-types">
            {categories.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </label>
        <label>
          Subcategory
          <input
            name="subcategory"
            maxLength={80}
            defaultValue={initial?.subcategory ?? ""}
          />
        </label>
        <label>
          Amount (₹)
          <input
            required
            name="amount"
            inputMode="decimal"
            pattern="[0-9]{1,12}([.][0-9]{1,2})?"
            defaultValue={initial?.amount}
          />
        </label>
        <label>
          Expense date
          <input type="date" name="date" required defaultValue={today} />
        </label>
        <label>
          Payment method
          <select name="method" defaultValue={initial?.method}>
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        {!personal && (
          <label>
            Repeat after this entry
            <select name="cadence">
              <option value="">One time</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </label>
        )}
      </div>
      <label>
        Description
        <input
          required
          name="description"
          maxLength={300}
          defaultValue={initial?.description}
        />
      </label>
      <label>
        Receipt · optional JPEG or PNG up to 1 MiB
        <input type="file" name="receipt" accept="image/png,image/jpeg" />
      </label>
      {problem && <p role="alert">{problem}</p>}
      <div className="row">
        <button disabled={reading} className="primary">
          {personal ? "Submit for approval" : "Record expense"}
        </button>
        <button type="button" disabled={reading} onClick={() => done()}>
          Cancel
        </button>
      </div>
    </form>
  );
}
const empty = { q: "", day: "", categoryId: "", status: "", method: "" };
export function Expenses({ base }: { base: string }) {
  const role = useRead<{ role: string }>(base);
  if (role.error) return <p role="alert">{role.error.message}</p>;
  if (!role.data) return <p>Loading expenses…</p>;
  return (
    <ExpenseBook
      key={base + role.data.role}
      base={base}
      role={role.data.role}
    />
  );
}
function ExpenseBook({ base, role }: { base: string; role: string }) {
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Kolkata",
  });
  const [month, select] = useState(today.slice(0, 7)),
    [page, go] = useState(1),
    [filters, filter] = useState(empty),
    [entry, show] = useState<Expense | "new">(),
    [message, notify] = useState("");
  const personal = role === "EMPLOYEE";
  const path =
    base + "/operations/" + (personal ? "expense-requests" : "expenses");
  const params = new URLSearchParams({ month, page: String(page) });
  for (const [name, value] of Object.entries(filters))
    if (value) params.set(name, value);
  const url = path + "?" + params;
  const { data, error } = useRead<Report>(url);
  function change(values: Partial<typeof empty>) {
    filter({ ...filters, ...values });
    go(1);
  }
  const [query, search] = useState("");
  function clear() {
    change(empty);
    search("");
  }
  return (
    <section className="operations expense-book">
      <div className="row">
        <h2>{personal ? "My expense requests" : "Operating expenses"}</h2>
        <button
          disabled={!!entry || !data}
          className="primary"
          onClick={() => {
            notify("");
            show("new");
          }}
        >
          + Expense
        </button>
      </div>
      {personal && (
        <p>
          Only your own requests appear here. An owner or manager must approve
          them before they count toward expenses.
        </p>
      )}
      {data?.firstPending && (
        <button
          onClick={() => {
            select(data.firstPending!);
            search("");
            change({ ...empty, status: "PENDING" });
          }}
        >
          {data.pending} pending across all months · View {data.firstPending}
        </button>
      )}
      {message && <p role="status">{message}</p>}
      {entry && (
        <Entry
          path={path}
          personal={personal}
          categories={data?.categories ?? []}
          initial={entry === "new" ? undefined : entry}
          today={today}
          done={(date) => {
            show(undefined);
            if (date) {
              clear();
              select(date.slice(0, 7));
              notify(
                personal ? "Request submitted for review." : "Expense posted.",
              );
            }
          }}
        />
      )}
      {!personal && <Schedules path={path} today={today} />}
      <div className="fields">
        <label>
          Report month
          <input
            type="month"
            value={month}
            onChange={(e) => {
              if (e.target.value) {
                select(e.target.value);
                change({ day: "" });
              }
            }}
          />
        </label>
        <label>
          Specific day
          <input
            type="date"
            value={filters.day}
            onChange={(e) => {
              if (e.target.value) select(e.target.value.slice(0, 7));
              change({ day: e.target.value });
            }}
          />
        </label>
        <label>
          Filter by category
          <select
            value={filters.categoryId}
            onChange={(e) => change({ categoryId: e.target.value })}
          >
            <option value="">All categories</option>
            {data?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Filter by method
          <select
            value={filters.method}
            onChange={(e) => change({ method: e.target.value })}
          >
            <option value="">All methods</option>
            {methods.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Filter by status
          <select
            value={filters.status}
            onChange={(e) => change({ status: e.target.value })}
          >
            <option value="">All statuses</option>
            {["PENDING", "POSTED", "REJECTED", "VOID"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <form
        className="lookup"
        onSubmit={(e) => {
          e.preventDefault();
          change({ q: query.trim() });
        }}
      >
        <input
          aria-label="Find expense"
          placeholder="Description, category or subcategory"
          type="search"
          maxLength={100}
          value={query}
          onChange={(e) => {
            search(e.target.value);
            if (!e.target.value) change({ q: "" });
          }}
        />
        <button>Search</button>
      </form>
      <div className="row">
        <button onClick={clear}>Clear filters</button>
        {!personal && !!data?.count && (
          <ExportExpenses url={url} month={month} />
        )}
      </div>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        <p>Loading expenses…</p>
      ) : (
        <>
          <h3>Posted expenses · {filters.day || month}</h3>
          <div className="expense-totals">
            {[
              ["Total", data.total],
              ["Cash", data.cash],
              ["Digital · UPI, card, bank", data.digital],
            ].map(([name, value]) => (
              <div key={name}>
                <small>{name}</small>
                <b>{price(value)}</b>
              </div>
            ))}
          </div>
          <details>
            <summary>Daily and category totals</summary>
            {data.daily.map((d) => (
              <div className="row" key={d.date}>
                <span>{d.date}</span>
                <b>{price(d.total)}</b>
              </div>
            ))}
            {data.categories
              .filter((c) => c.total !== "0.00")
              .map((c) => (
                <div className="row" key={c.id}>
                  <span>{c.name}</span>
                  <b>{price(c.total)}</b>
                </div>
              ))}
            {!data.daily.length && <p>No posted expenses match.</p>}
          </details>
          <h2 className="mt-5">Expense history · {data.count}</h2>
          {!data.count && <p>No matching expenses.</p>}
          {data.rows.map((r) => (
            <ExpenseRow
              key={r.id}
              row={r}
              role={role}
              path={path}
              repeat={
                entry
                  ? undefined
                  : () => {
                      notify("");
                      show(r);
                      requestAnimationFrame(() =>
                        document
                          .querySelector<HTMLInputElement>(
                            '.expense-book input[name="category"]',
                          )
                          ?.focus(),
                      );
                    }
              }
            />
          ))}
          <Pager count={data.count} size={25} page={page} go={go} />
        </>
      )}
    </section>
  );
}
