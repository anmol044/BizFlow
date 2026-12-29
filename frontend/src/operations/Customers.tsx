import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Search } from "lucide-react";
import Workspace from "../inventory/Workspace";
import { api } from "../inventory/api";
import { Receipt, type Summary } from "../sales/History";
import { price } from "../sales/draft";
import "../sales/sales.css";
import "./operations.css";
import { Directory, Match } from "./Directory";

export default function Customers() {
  return (
    <Workspace title="Customers">
      {(id) => (
        <>
          <Directory base={"/businesses/" + id} />
          <Collections key={id} businessId={id} />
        </>
      )}
    </Workspace>
  );
}
export function Collections({ businessId }: { businessId: string }) {
  const base = "/businesses/" + businessId + "/invoices";
  const [scope, filter] = useState("outstanding"),
    [page, go] = useState(1),
    [query, search] = useState(""),
    [selected, open] = useState("");
  const params = new URLSearchParams({ scope, page: String(page), q: query });
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["collections", base, scope, page, query],
    queryFn: () => api<{ count: number; rows: Summary[] }>(base + "?" + params),
    enabled: !selected,
    gcTime: 0,
    retry: false,
  });
  if (selected)
    return (
      <div className="sales">
        <button
          className="mb-4 inline-flex items-center gap-2"
          onClick={() => open("")}
        >
          <ArrowLeft size={16} />
          Back to customer invoices
        </button>
        <Receipt key={selected} id={selected} base={base} />
        <Match base={"/businesses/" + businessId} id={selected} />
      </div>
    );
  return (
    <section className="operations">
      <div className="row">
        <h2>Customer invoices</h2>
        <button disabled={isFetching} onClick={() => refetch()}>
          Refresh
        </button>
      </div>
      <p>Open an invoice to see its payments or record a collection.</p>
      <div className="flex flex-wrap gap-2 my-4">
        {[
          ["outstanding", "Outstanding"],
          ["overdue", "Overdue"],
          ["named", "All named invoices"],
        ].map(([value, label]) => (
          <button
            key={value}
            aria-pressed={scope === value}
            onClick={() => {
              filter(value);
              go(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        className="lookup"
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q")).trim());
          go(1);
        }}
      >
        <input
          aria-label="Search customer invoices"
          name="q"
          defaultValue={query}
          type="search"
          placeholder="Customer, invoice number, product or SKU"
          maxLength={120}
          onChange={(e) => {
            if (!e.target.value) {
              search("");
              go(1);
            }
          }}
        />
        <button className="primary inline-flex items-center gap-2">
          <Search size={16} />
          Search
        </button>
      </form>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        <p role="status">Loading customer invoices…</p>
      ) : (
        <>
          <p className="my-4" role="status">
            {data.count
              ? data.count + " invoice" + (data.count === 1 ? "" : "s")
              : query
                ? "No matching customer invoices."
                : scope === "outstanding"
                  ? "No outstanding invoices."
                  : scope === "overdue"
                    ? "No overdue invoices."
                    : "No named invoices yet."}
          </p>
          {data.rows.map((row) => (
            <div className="invoice-row" key={row.id}>
              <div>
                <b>{row.customer}</b>
                <small>
                  {row.number} ·{" "}
                  {new Date(row.createdAt).toLocaleDateString("en-IN")}
                </small>
              </div>
              <div>
                <small>Invoice total</small>
                {price(row.total)}
              </div>
              <div>
                <small>
                  {row.status} {row.dueDate && " · Due " + row.dueDate}
                </small>
                <b>Due {price(row.due)}</b>
              </div>
              <button
                aria-label={"Open " + row.number}
                onClick={() => open(row.id)}
              >
                View invoice
              </button>
            </div>
          ))}
          {(data.count > 20 || page > 1) && (
            <div className="row mt-4">
              <button disabled={page === 1} onClick={() => go(page - 1)}>
                Previous
              </button>
              Page {page}
              <button
                disabled={page * 20 >= data.count}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
