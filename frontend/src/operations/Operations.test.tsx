// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { Expenses } from "./Operations";
import { Directory } from "./Directory";
import { Orders } from "./Orders";
vi.mock("../inventory/api", () => ({ api: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function view(ui: React.ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>,
  );
}
it("allows customer creation but hides profile edits and ledger from employees", async () => {
  vi.mocked(api).mockResolvedValue({
    manage: false,
    rows: [{ id: "one", name: "Jay" }],
  });
  view(<Directory base="/businesses/test" />);
  await screen.findByText(/Jay/);
  expect(screen.queryByText("Ledger")).toBeNull();
  expect(screen.queryByText("Edit")).toBeNull();
  fireEvent.click(screen.getByText("+ Customer"));
  expect(screen.getByText("Save customer")).toBeTruthy();
});
it("changes expense month and displays reported totals", async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith("/test")
      ? { role: "OWNER" }
      : path.endsWith("/recurring")
        ? []
        : {
            cash: "0.00",
            digital: "235.40",
            daily: [{ date: "2026-01-01", total: "235.40" }],
            count: 1,
            total: "235.40",
            categories: [{ name: "Rent", total: "235.40", id: "r" }],
            rows: [
              {
                id: "1",
                description: "Office",
                date: "2026-01-01",
                amount: "235.40",
                categoryId: "r",
                method: "BANK",
              },
            ],
          },
  );
  view(<Expenses base="/businesses/test" />);
  expect(await screen.findByText("Office")).toBeTruthy();
  expect(screen.getAllByText("₹235.40")).toHaveLength(5);
  fireEvent.change(screen.getByLabelText("Report month"), {
    target: { value: "2025-04" },
  });
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/businesses/test/operations/expenses?month=2025-04&page=1",
    ),
  );
});
it("hides receipt actions on a delivered purchase", async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith("suppliers")
      ? [{ id: "s", name: "Store" }]
      : {
          orders: [
            {
              id: "p",
              reference: "PO1",
              supplier: { name: "Store" },
              createdAt: "2025-01-01",
              receivedAt: "2025-01-02",
              invoice: "B2",
              total: "14.00",
              items: [],
            },
          ],
          count: 1,
        },
  );
  view(<Orders base="/businesses/test" directory={false} />);
  await screen.findByText(/Invoice B2/);
  expect(screen.queryByText("Receive full order")).toBeNull();
});

it("searches supplier documents without losing the supplier filter", async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith("suppliers")
      ? [{ id: "s", name: "Store" }]
      : path.endsWith("/ledger")
        ? { balance: "0.00", rows: [] }
        : { orders: [], count: 0 },
  );
  view(<Orders base="/businesses/test" directory={false} />);
  fireEvent.change(await screen.findByLabelText("Filter supplier"), {
    target: { value: "s" },
  });
  fireEvent.change(screen.getByLabelText("Find supplier invoice or order"), {
    target: { value: "INV/1" },
  });
  fireEvent.click(screen.getByText("Search"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/businesses/test/operations/purchases?page=1&q=INV%2F1&supplierId=s",
    ),
  );
  expect(
    await screen.findByText("No matching supplier invoices or orders."),
  ).toBeTruthy();
});

import { CreditPanel, SupplierLedger } from "./Accounts";
it("previews advances and opens reminders only on request", async () => {
  vi.mocked(api).mockResolvedValue({});
  view(
    <CreditPanel
      path="/collect"
      name="Jay"
      data={{ balance: "8.99", storeCredit: "2.00", collections: [] }}
    />,
  );
  expect(
    decodeURIComponent(
      screen.getByRole("link", { hidden: true }).getAttribute("href")!,
    ),
  ).toContain("Jay, your outstanding invoice balance is ₹8.99");
  fireEvent.change(screen.getByLabelText("Amount (₹)"), {
    target: { value: "10" },
  });
  expect(screen.getByText(/₹1.01 will become/)).toBeTruthy();
  fireEvent.click(screen.getByText("Record collection"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/collect",
      "POST",
      expect.objectContaining({
        method: "CASH",
        amount: "10",
        requestId: expect.any(String),
      }),
    ),
  );
});
it("excludes legacy invoices from supplier payment actions", async () => {
  vi.mocked(api).mockResolvedValue({
    balance: "2.00",
    rows: [
      { id: "old", invoice: "OLD", due: null, payments: [] },
      { id: "new", invoice: "NEW", due: "2.00", payments: [] },
    ],
  });
  view(<SupplierLedger path="/supplier" orders="/orders" />);
  await screen.findByText(/Unverified history/);
  fireEvent.click(screen.getByText(/NEW/));
  fireEvent.change(screen.getByLabelText("UPI (₹)"), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByText("Record supplier payment"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/orders/new/payments",
      "POST",
      expect.objectContaining({ upi: "2", cash: "0", card: "0" }),
    ),
  );
});

import { expenseCsv, type Expense } from "./ExpenseActions";
it("submits staff requests without management actions or export", async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith("/test")
      ? { role: "EMPLOYEE" }
      : {
          cash: "0",
          digital: "0",
          count: 0,
          total: "0",
          daily: [],
          categories: [],
          rows: [],
        },
  );
  view(<Expenses base="/businesses/test" />);
  await screen.findByText("No matching expenses.");
  fireEvent.click(screen.getByText("+ Expense"));
  expect(screen.queryByText("Record expense")).toBeNull();
  expect(screen.queryByText("Export filtered CSV")).toBeNull();
  expect(screen.queryByText("Repeat after this entry")).toBeNull();
  fireEvent.change(screen.getByLabelText(/Category ·/), {
    target: { value: "Travel" },
  });
  fireEvent.change(screen.getByLabelText("Amount (₹)"), {
    target: { value: "99.91" },
  });
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: "Bus" },
  });
  fireEvent.click(screen.getByText("Submit for approval"));
  await screen.findByText("Request submitted for review.");
  expect(api).toHaveBeenCalledWith(
    "/businesses/test/operations/expense-requests",
    "POST",
    expect.objectContaining({
      category: "Travel",
      amount: "99.91",
      method: "CASH",
      requestId: expect.any(String),
    }),
  );
});
it("exports quoted expense data with inactive values excluded from posted amounts", () => {
  const text = expenseCsv([
    {
      id: "1",
      category: { name: "Rent" },
      description: "=1+1",
      date: "2025-01-01",
      amount: "45.00",
      status: "VOID",
      method: "UPI",
    } as Expense,
  ]);
  expect(text).toContain("'=1+1");
  expect(text).toContain('"45.00","VOID","0.00"');
});
it("filters management history and keeps owner controls away from managers", async () => {
  vi.mocked(api).mockImplementation(async (path) =>
    path.endsWith("/test")
      ? { role: "MANAGER" }
      : path.endsWith("/recurring")
        ? []
        : {
            cash: "2",
            digital: "0",
            count: 1,
            total: "2",
            daily: [],
            categories: [],
            rows: [
              {
                id: "e",
                date: "2026-01-01",
                description: "Taxi",
                method: "CASH",
                amount: "2",
                status: "POSTED",
              },
            ],
          },
  );
  view(<Expenses base="/businesses/test" />);
  await screen.findByText("Taxi");
  expect(screen.queryByText("Void expense")).toBeNull();
  fireEvent.change(screen.getByLabelText("Specific day"), {
    target: { value: "2026-01-01" },
  });
  fireEvent.change(screen.getByLabelText("Filter by method"), {
    target: { value: "CASH" },
  });
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/businesses/test/operations/expenses?month=2026-01&page=1&day=2026-01-01&method=CASH",
    ),
  );
});
