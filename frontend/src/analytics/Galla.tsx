import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import Workspace from "../inventory/Workspace";
import { api } from "../inventory/api";
import { AccountTable, inr } from "./AccountTable";
import { decimal, paise } from "../sales/draft";
import CashCount from "./CashCount";
import "./galla.css";
type Totals = { cash: string; upi: string; card: string };
type Report = {
  opening: string | null;
  netCash: string;
  expected: Totals;
  movements: string[][];
  bank: string;
  warnings: string[];
};
type Entry = {
  action: string;
  actor: string;
  createdAt: string;
  version: number;
  note: string;
  snapshot: {
    cash: string | null;
    diff: string | null;
    digital: null | {
      upi: string;
      upiDiff: string;
      card: string;
      cardDiff: string;
    };
    expected: Totals;
    report?: Report;
  };
};
type State = {
  role: string;
  version: number;
  digest: string;
  closed: boolean;
  changed?: boolean;
  live?: Report;
  history?: Entry[];
};
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
function variance(input: string, expected: string) {
  const parse = (v: string) => {
    const n = paise(v.replace(/^-/, ""));
    return n === null ? null : v.startsWith("-") ? -n : n;
  };
  const actual = parse(input),
    target = parse(expected);
  if (actual === null || target === null) return "Enter an amount";
  const d = actual - target;
  return d === 0n
    ? "Matched"
    : (d < 0n ? "Short " : "Excess ") + inr(decimal(d < 0n ? -d : d));
}
function Controls({
  state,
  date,
  path,
  refresh,
}: {
  state: State;
  date: string;
  path: string;
  refresh: () => Promise<unknown>;
}) {
  const staff = state.role === "EMPLOYEE";
  const [action, choose] = useState(
    state.closed
      ? "REOPEN"
      : !state.version
        ? "OPEN"
        : staff
          ? "HANDOVER"
          : "CLOSE",
  );
  const [cash, count] = useState(""),
    [upi, setUpi] = useState(""),
    [card, setCard] = useState(""),
    [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(path, "POST", {
        date,
        version: state.version,
        digest: state.digest,
        action,
        note,
        ...(action === "REOPEN" ? {} : { cash }),
        ...(action === "CLOSE" ? { upi, card } : {}),
      }),
    onSuccess: async () => {
      await refresh();
    },
  });
  if (state.closed && state.role !== "OWNER") return null;
  if (staff && !state.version)
    return (
      <section>
        Ask a manager to confirm the opening float before handover.
      </section>
    );
  const expected = state.live?.expected;
  const needsNote =
    action === "REOPEN" ||
    action === "HANDOVER" ||
    (action === "OPEN" && state.version > 0) ||
    (action === "CLOSE" &&
      cash &&
      upi &&
      card &&
      expected &&
      [
        variance(cash, expected.cash),
        variance(upi, expected.upi),
        variance(card, expected.card),
      ].some((v) => v !== "Matched"));
  return (
    <section className="accounts">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2>
          {action === "REOPEN"
            ? "Reopen this day"
            : action === "OPEN"
              ? "Confirm opening float"
              : action === "HANDOVER"
                ? "Shift handover"
                : "Review daily closing"}
        </h2>
        {!staff && !state.closed && state.version > 0 && (
          <label>
            Drawer action
            <select
              value={action}
              disabled={save.isPending}
              onChange={(e) => {
                choose(e.target.value);
                count("");
                setUpi("");
                setCard("");
                setNote("");
                save.reset();
              }}
            >
              <option value="CLOSE">Close day</option>
              <option value="HANDOVER">Shift handover</option>
              <option value="OPEN">Correct opening float</option>
            </select>
          </label>
        )}
        {action !== "REOPEN" && (
          <>
            <CashCount key={action} onChange={count} />
            <p>
              Use the calculator or enter a total below. Enter 0 for an empty
              drawer.
            </p>
            <div className="fields">
              <label>
                {action === "OPEN" ? "Opening cash" : "Counted cash"} (₹)
                <input
                  required
                  inputMode="decimal"
                  pattern="[0-9]{1,14}([.][0-9]{1,2})?"
                  value={cash}
                  onChange={(e) => count(e.target.value)}
                />
                {expected &&
                  action !== "OPEN" &&
                  cash &&
                  variance(cash, expected.cash)}
              </label>
              {action === "CLOSE" && expected && (
                <>
                  <label>
                    Actual net UPI (₹)
                    <input
                      required
                      value={upi}
                      onChange={(e) => setUpi(e.target.value)}
                      pattern="-?[0-9]{1,14}([.][0-9]{1,2})?"
                    />
                    {upi && variance(upi, expected.upi)}
                  </label>
                  <label>
                    Actual net card (₹)
                    <input
                      required
                      value={card}
                      onChange={(e) => setCard(e.target.value)}
                      pattern="-?[0-9]{1,14}([.][0-9]{1,2})?"
                    />
                    {card && variance(card, expected.card)}
                  </label>
                </>
              )}
            </div>
          </>
        )}
        <label>
          Explanation {needsNote ? "(required)" : "(optional)"}
          <input
            maxLength={400}
            required={!!needsNote}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <p>
          Counts never adjust the accounting ledger. Closing freezes this report
          and allows later transactions.
        </p>
        {save.error && <p role="alert">{save.error.message}</p>}
        <button
          className="primary"
          disabled={save.isPending || (!!needsNote && !note.trim())}
        >
          {action === "OPEN"
            ? "Save opening"
            : action === "CLOSE"
              ? "Confirm daily close"
              : action === "HANDOVER"
                ? "Submit handover"
                : "Confirm reopening"}
        </button>
      </form>
    </section>
  );
}
function Day({ id }: { id: string }) {
  const [date, select] = useState(today);
  const path = "/businesses/" + id + "/galla";
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["galla", id, date],
    queryFn: () => api<State>(path + "?date=" + date),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const report = data?.closed ? data.history?.[0].snapshot.report : data?.live;
  return (
    <>
      <section className="accounts row">
        <label>
          Business date (IST)
          <input
            type="date"
            value={date}
            max={today()}
            min="1900-01-01"
            disabled={data?.role === "EMPLOYEE"}
            onChange={(e) => {
              if (e.target.value) select(e.target.value);
            }}
          />
        </label>
        <button disabled={isFetching} onClick={() => void refetch()}>
          Refresh drawer
        </button>
      </section>
      {error ? (
        <section role="alert">
          {error.message} <button onClick={() => select(today())}>Today</button>
        </section>
      ) : !data ? (
        <section>Reading drawer…</section>
      ) : (
        <>
          <section className="accounts">
            <h2>
              {data.closed
                ? "Day closed"
                : data.version
                  ? "Drawer open"
                  : "Opening required"}
            </h2>
            {data.changed && (
              <p role="alert">
                Ledger changed after closing. The saved report is unchanged.
                Review with an owner before reopening. Live expected cash{" "}
                {inr(data.live!.expected.cash)}, UPI{" "}
                {inr(data.live!.expected.upi)}, card{" "}
                {inr(data.live!.expected.card)}.
              </p>
            )}
            {report && (
              <>
                <div className="fields">
                  {[
                    ["Opening float", report.opening],
                    ["Net cash movement", report.netCash],
                    [
                      "Expected cash",
                      report.opening ? report.expected.cash : null,
                    ],
                    ["Net UPI", report.expected.upi],
                    ["Net card", report.expected.card],
                    ["Other bank (excluded)", report.bank],
                  ].map(([label, value]) => (
                    <div className="book-card" key={label}>
                      {label}
                      <strong>{value ? inr(value) : "Pending"}</strong>
                    </div>
                  ))}
                </div>
                {report.warnings.map((v, i) => (
                  <p key={i}>{v}</p>
                ))}
              </>
            )}
          </section>
          <Controls
            key={date + ":" + data.version + data.digest}
            state={data}
            date={date}
            path={path}
            refresh={refetch}
          />
          {data.history && (
            <AccountTable
              month={date}
              sheet={{
                title: "Drawer history",
                headers: [
                  "Action",
                  "Time (IST)",
                  "By",
                  "Expected cash",
                  "Count",
                  "Cash difference",
                  "UPI",
                  "UPI difference",
                  "Card",
                  "Card difference",
                  "Note",
                ],
                currency: [3, 4, 5, 6, 7, 8, 9],
                rows: data.history.map((h) => {
                  const s = h.snapshot,
                    d = s.digital;
                  return [
                    h.action,
                    new Date(h.createdAt).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    }),
                    h.actor,
                    s.diff !== null ? s.expected.cash : "",
                    s.cash ?? "",
                    s.diff ?? "",
                    d?.upi ?? "",
                    d?.upiDiff ?? "",
                    d?.card ?? "",
                    d?.cardDiff ?? "",
                    h.note,
                  ];
                }),
              }}
            />
          )}
          {report && (
            <AccountTable
              month={date}
              sheet={{
                title: "Ledger movements",
                headers: ["Type", "Reference", "Channel", "Net"],
                currency: [3],
                rows: report.movements.map((row) => row.slice(1)),
              }}
            />
          )}
        </>
      )}
    </>
  );
}
export default function Galla() {
  return (
    <Workspace title="Cash closing">
      {(id) => <Day key={id} id={id} />}
    </Workspace>
  );
}
