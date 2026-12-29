import { useState } from "react";
import {
  ContactForm,
  person,
  useRead,
  useSave,
  type Customers,
  type Contact,
} from "./common";
import { Receipt } from "../sales/History";
import { price } from "../sales/draft";
import { CreditPanel, type Credit } from "./Accounts";
type Ledger = Credit & {
  balance: string;
  overdue: string;
  rows: {
    id: string;
    number: string;
    total: string;
    due: string;
    dueDate?: string;
    late: boolean;
    cancelled: boolean;
  }[];
  entries: { date: string; number: string; kind: string; amount: string }[];
};
export function Directory({ base }: { base: string }) {
  const path = base + "/operations/customers";
  const { data, error } = useRead<Customers>(path);
  const [edit, set] = useState<Contact | "new">(),
    [query, search] = useState(""),
    [id, select] = useState("");
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <section>Loading profiles…</section>;
  const selected = data.rows.find((c) => c.id === id);
  const rows = data.rows.filter((c) =>
    [c.name, c.phone, c.email]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <section className="operations">
        <div className="row">
          <h2>Customer profiles</h2>
          <button className="primary" onClick={() => set("new")}>
            + Customer
          </button>
        </div>
        {edit ? (
          <ContactForm
            base={path}
            current={edit === "new" ? undefined : edit}
            close={() => set(undefined)}
          />
        ) : (
          <>
            <input
              type="search"
              aria-label="Find customer"
              placeholder="Search by name, phone or email"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {!rows.length && <p className="mt-3">No matching profiles.</p>}
            {rows.map((c) => (
              <div key={c.id} className="row record">
                <div>
                  <b>{person(c)}</b>
                  <small>
                    {c.email} {c.address}
                  </small>
                </div>
                {data.manage && (
                  <div className="flex gap-2">
                    <button onClick={() => set(c)}>Edit</button>
                    <button
                      aria-pressed={id === c.id}
                      onClick={() => select(c.id)}
                    >
                      Ledger
                    </button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </section>
      {selected && data.manage && (
        <Account key={selected.id} base={base} customer={selected} />
      )}
    </>
  );
}
function Account({ base, customer }: { base: string; customer: Contact }) {
  const { data, error } = useRead<Ledger>(
    base + "/operations/customers/" + customer.id + "/ledger",
  );
  const [invoice, open] = useState("");
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <section>Loading ledger…</section>;
  if (invoice)
    return (
      <div className="sales">
        <button onClick={() => open("")}>Back to ledger</button>
        <Receipt base={base + "/invoices"} id={invoice} />
      </div>
    );
  return (
    <section className="operations">
      <h2>{person(customer)}</h2>
      <div className="fields">
        <b>Outstanding · {price(data.balance)}</b>
        <b>Overdue · {price(data.overdue)}</b>
      </div>
      <CreditPanel
        path={base + "/operations/customers/" + customer.id + "/collections"}
        name={customer.name}
        data={data}
      />
      {!data.rows.length && (
        <p>No linked invoices. Open a customer invoice to match it.</p>
      )}
      {data.rows.map((r) => (
        <div className="row record" key={r.id}>
          <div>
            <b>
              {r.number} · {price(r.total)}
            </b>
            <small>
              {r.cancelled
                ? "Cancelled"
                : r.late
                  ? "Overdue since " + r.dueDate
                  : r.dueDate
                    ? "Due " + r.dueDate
                    : "No due date"}
            </small>
          </div>
          <span>Balance {price(r.due)}</span>
          <button onClick={() => open(r.id)}>View invoice</button>
        </div>
      ))}
      <h2 className="mt-4">Credit ledger</h2>
      {data.entries.map((entry, i) => (
        <div key={i} className="row record">
          <div>
            {entry.number} · {entry.kind}
            <small>{new Date(entry.date).toLocaleString("en-IN")}</small>
          </div>
          <b>
            {entry.amount.startsWith("-") ? "−" : "+"}
            {price(entry.amount.replace("-", ""))}
          </b>
        </div>
      ))}
    </section>
  );
}
export function Match({ base, id }: { base: string; id: string }) {
  const list = useRead<Customers>(base + "/operations/customers");
  const { data } = useRead<{
    customer: string;
    customerId?: string;
    dueDate?: string;
  }>(base + "/invoices/" + id);
  const action = useSave(base + "/operations/match/" + id, () => {});
  if (!data || !list.data?.manage) return null;
  return (
    <section>
      <h2>
        {data.customerId ? "Linked customer" : "Match invoice to a profile"}
      </h2>
      <form
        className="fields"
        key={data.customerId ?? id}
        onSubmit={(e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          action.mutate({
            customerId: data.customerId || fields.get("customerId"),
            dueDate: fields.get("dueDate") || null,
          });
        }}
      >
        <label>
          Customer
          <select
            name="customerId"
            required
            defaultValue={data.customerId ?? ""}
            disabled={!!data.customerId}
          >
            <option value="">Select the correct profile</option>
            {list.data.rows.map((c) => (
              <option value={c.id} key={c.id}>
                {person(c)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Due date (optional)
          <input type="date" name="dueDate" defaultValue={data.dueDate ?? ""} />
        </label>
        <button disabled={action.isPending}>
          {data.customerId ? "Save due date" : "Confirm customer link"}
        </button>
      </form>
      {action.error && <p role="alert">{action.error.message}</p>}
      {action.isSuccess && <p role="status">Saved.</p>}
    </section>
  );
}
