import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { decimal, paise, price } from "./draft";
type Totals = {
  number: string;
  amount: string;
  reduced: string;
  restored: string;
  applied: string;
  collected: string;
  refund: string;
};
export type Note = Totals & {
  reason: string;
  method: string;
  createdAt: string;
  replacement?: string;
  lines: {
    sku: string;
    good: string;
    damaged: string;
    unit: string;
    tax: string;
    amount: string;
  }[];
};
export type RequestRow = {
  id: string;
  status: string;
  reason: string;
  createdAt: string;
};
function usePost() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ path, data }: { path: string; data: object }) =>
      api(path, "POST", data),
    onSuccess: async () => {
      await Promise.all(
        [
          "sales",
          "financial",
          "activity",
          "inventory",
          "operations",
          "analytics",
          "collections",
        ].map((key) => cache.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
}
function Breakdown({ n, method }: { n: Totals; method: string }) {
  return (
    <div>
      <p>Credit note · {price(n.amount)}</p>
      <p>
        Due reduction {price(n.reduced)} · Store credit restored{" "}
        {price(n.restored)}
      </p>
      <p>
        Applied to exchange {price(n.applied)} · Replacement total{" "}
        {price(decimal(paise(n.applied)! + paise(n.collected)!))}
      </p>
      <b>
        Refund {price(n.refund)} · Collect {price(n.collected)} ({method})
      </b>
    </div>
  );
}
export function Notes({ notes }: { notes: Note[] }) {
  return notes.map((n) => (
    <details key={n.number} className="payment-summary">
      <summary>
        {n.number} · {price(n.amount)}{" "}
        {n.replacement && " · Replacement " + n.replacement}
      </summary>
      <p>
        {new Date(n.createdAt).toLocaleString("en-IN")} · {n.reason}
      </p>
      {n.lines.map((l) => (
        <p key={l.sku}>
          {l.sku} · Good {l.good} · Damaged {l.damaged} {l.unit} ·{" "}
          {price(l.amount)} including tax {price(l.tax)}
        </p>
      ))}
      <Breakdown n={n} method={n.method} />
    </details>
  ));
}
export function Settlement({
  path,
  input,
  edit,
}: {
  path: string;
  input: {
    method: string;
    reason: string;
    items: object[];
    replacements: object[];
  };
  edit: () => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const { data, error } = useQuery({
    queryKey: ["return-preview", path, requestId],
    queryFn: () =>
      api<Totals & { quote: string }>(path + "/preview", "POST", input),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  });
  const save = usePost();
  return (
    <>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : data ? (
        <>
          <Breakdown n={data} method={input.method} />
          <p>
            Confirm only after checking the goods and settling any difference.
            This records the transaction and does not transfer money.
          </p>
          <button
            className="primary"
            disabled={save.isPending || save.isSuccess}
            onClick={() =>
              save.mutate({
                path,
                data: { ...input, quote: data.quote, requestId },
              })
            }
          >
            Confirm and issue credit note
          </button>
        </>
      ) : (
        <p role="status">Checking invoice…</p>
      )}
      {save.isSuccess && (
        <p role="status">
          Credit note issued. Check invoice history before retrying.
        </p>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      <button type="button" disabled={save.isPending} onClick={edit}>
        Edit draft
      </button>
    </>
  );
}
export function Cancellations({
  path,
  rows,
  manage,
  eligible,
}: {
  path: string;
  rows: RequestRow[];
  manage: boolean;
  eligible: boolean;
}) {
  const save = usePost();
  const url = path + "/cancellations";
  return (
    <div className="mt-5">
      {rows.map((row) => (
        <div className="entry" key={row.id}>
          <p>
            Cancellation · {row.status} · {row.reason} ·{" "}
            {new Date(row.createdAt).toLocaleString("en-IN")}
          </p>
          {manage && row.status === "PENDING" && (
            <details>
              <summary>Review cancellation</summary>
              <p>
                Approval restores stock and reverses payments. Handle external
                refunds separately.
              </p>
              {["APPROVED", "REJECTED"].map((status) => (
                <button
                  key={status}
                  disabled={save.isPending}
                  onClick={() =>
                    save.mutate({ path: url + "/" + row.id, data: { status } })
                  }
                >
                  {status === "APPROVED"
                    ? "Approve cancellation"
                    : "Reject request"}
                </button>
              ))}
            </details>
          )}
        </div>
      ))}
      {!manage && eligible && (
        <details>
          <summary>Request cancellation</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate({
                path: url,
                data: { reason: new FormData(e.currentTarget).get("reason") },
              });
            }}
          >
            <label>
              Cancellation reason
              <input name="reason" required maxLength={200} />
            </label>
            <button disabled={save.isPending}>Submit request</button>
          </form>
        </details>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
    </div>
  );
}
