import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../inventory/api";
import type { Line } from "./draft";
export type Held = {
  requestId: string;
  revision: number;
  customer: string;
  customerId?: string;
  dueDate?: string;
  lines: (Line & { priceChanged: boolean })[];
};
type Summary = {
  id: string;
  revision: number;
  updatedAt: string;
  count: number;
  customer: string;
};
export default function Parked({
  base,
  resume,
  busy,
  disabled,
}: {
  base: string;
  resume: (bill: Held) => void;
  busy: (value: boolean) => void;
  disabled: boolean;
}) {
  const [open, toggle] = useState(false);
  const cache = useQueryClient();
  const path = base + "/parked";
  const bills = useQuery({
    queryKey: ["parked", base],
    queryFn: () => api<Summary[]>(path),
    enabled: open,
    gcTime: 0,
    retry: false,
  });
  const action = useMutation({
    mutationFn: async ({
      bill,
      discard,
    }: {
      bill: Summary;
      discard: boolean;
    }) => {
      const url = path + "/" + bill.id;
      if (discard) {
        await api(url, "DELETE", { revision: bill.revision });
        return;
      }
      return api<Held>(url);
    },
    onMutate: () => busy(true),
    onSuccess: (bill) => {
      if (bill) {
        resume(bill);
        toggle(false);
      }
    },
    onSettled: () => {
      busy(false);
      void cache.invalidateQueries({ queryKey: ["parked", base] });
    },
  });
  return (
    <div className="parked mb-4">
      <button aria-expanded={open} onClick={() => toggle(!open)}>
        Parked bills
      </button>
      {open && (
        <section className="mt-2">
          <h2>My parked bills</h2>
          <p className="text-sm">
            Stock is not reserved. Resume into an empty draft to check current
            prices and quantities.
          </p>
          {bills.error ? (
            <button onClick={() => bills.refetch()}>
              Could not load · Retry
            </button>
          ) : !bills.data ? (
            <p role="status">Loading…</p>
          ) : !bills.data.length ? (
            <p>No parked bills.</p>
          ) : (
            bills.data.map((b) => (
              <div className="row entry" key={b.id}>
                <div>
                  <b>
                    {b.customer || "Walk-in"} · {b.count}{" "}
                    {b.count === 1 ? "item" : "items"}
                  </b>
                  <small>
                    {new Date(b.updatedAt).toLocaleString("en-IN")} ·{" "}
                    {b.id.slice(0, 8)}
                  </small>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    className="primary"
                    disabled={action.isPending || disabled}
                    onClick={() => action.mutate({ bill: b, discard: false })}
                  >
                    Resume
                  </button>
                  <button
                    disabled={action.isPending || disabled}
                    onClick={() => {
                      if (window.confirm("Discard this parked bill?"))
                        action.mutate({ bill: b, discard: true });
                    }}
                  >
                    Discard
                  </button>
                </div>
              </div>
            ))
          )}
          {action.error && (
            <p role="alert">
              {action.error.message}. Refresh the list or check product
              availability.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
