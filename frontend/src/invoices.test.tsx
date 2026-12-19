// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Invoices from "./Invoices";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

it("shows My Bills Today only for EMPLOYEE and hides breakdowns/export", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/bills?")) {
        return jsonResponse({
          success: true,
          data: {
            bills: [
              {
                id: "b-1",
                billNumber: "INV-0001",
                status: "COMPLETED",
                grandTotal: "250.00",
                amountPaid: "100.00",
                amountDue: "150.00",
                paymentStatus: "PARTIAL",
                discountAmount: "0.00",
                itemCount: 2,
                createdAt: "2026-12-19T05:00:00Z",
                customer: { id: "c-1", name: "Ramesh", phone: "9876543210" },
                createdBy: { id: "u-1", name: "Ravi" },
                billedBy: { id: "u-1", name: "Ravi", role: "EMPLOYEE" },
                paymentMethods: ["CASH", "UDHAAR"],
                payments: [],
              },
            ],
            pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
            summary: {
              billCount: 1,
              totalBilled: "250.00",
              totalCollected: "100.00",
              totalDue: "150.00",
              totalGst: "12.00",
            },
          },
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  wrap(<Invoices businessId="s-1" businessName="Gupta Store" role="EMPLOYEE" />);
  expect(await screen.findByText("My Bills Today")).toBeTruthy();
  expect(await screen.findByText("INV-0001")).toBeTruthy();
  expect(screen.queryByRole("tab", { name: "By Staff" })).toBeNull();
  expect(screen.queryByRole("tab", { name: "By Time" })).toBeNull();
  expect(screen.queryByText("Export CSV")).toBeNull();
});

it("shows By Staff, By Time, Export CSV, and Collect Due drawer for OWNER", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/members")) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url.includes("/bills/b-1")) {
        return jsonResponse({
          success: true,
          data: {
            idempotent: false,
            id: "b-1",
            businessId: "s-1",
            business: { name: "Gupta Store", address: null, phone: null, gstin: null },
            billNumber: "INV-0001",
            clientRequestId: "req-1",
            status: "COMPLETED",
            subtotal: "250.00",
            discountType: "NONE",
            discountAmount: "0.00",
            taxableValue: "250.00",
            totalGst: "0.00",
            grandTotal: "250.00",
            amountPaid: "100.00",
            amountDue: "150.00",
            paymentStatus: "PARTIAL",
            cashTendered: null,
            changeReturned: null,
            note: null,
            createdAt: "2026-12-19T05:00:00Z",
            createdBy: { id: "u-1", name: "Ravi", loginId: "ravi" },
            billedBy: { id: "u-1", name: "Ravi", role: "EMPLOYEE" },
            customer: { id: "c-1", name: "Ramesh", phone: "9876543210", currentBalance: "150.00" },
            items: [],
            payments: [{ id: "p-1", method: "CASH", amount: "100.00", reference: null, createdAt: "2026-12-19T05:00:00Z" }],
            settlements: [],
            estimatedMargin: "40.00",
            marginPartial: false,
          },
        });
      }
      if (url.includes("/bills?")) {
        return jsonResponse({
          success: true,
          data: {
            bills: [
              {
                id: "b-1",
                billNumber: "INV-0001",
                status: "COMPLETED",
                grandTotal: "250.00",
                amountPaid: "100.00",
                amountDue: "150.00",
                paymentStatus: "PARTIAL",
                discountAmount: "0.00",
                itemCount: 1,
                createdAt: "2026-12-19T05:00:00Z",
                customer: { id: "c-1", name: "Ramesh", phone: "9876543210" },
                createdBy: { id: "u-1", name: "Ravi" },
                billedBy: { id: "u-1", name: "Ravi", role: "EMPLOYEE" },
                paymentMethods: ["CASH", "UDHAAR"],
                payments: [],
              },
            ],
            pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
            summary: {
              billCount: 1,
              totalBilled: "250.00",
              totalCollected: "100.00",
              totalDue: "150.00",
              totalGst: "0.00",
              estimatedMargin: "40.00",
              marginPartial: false,
            },
          },
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  wrap(<Invoices businessId="s-1" businessName="Gupta Store" role="OWNER" />);
  expect(await screen.findByRole("tab", { name: "By Staff" })).toBeTruthy();
  expect(screen.getByRole("tab", { name: "By Time" })).toBeTruthy();
  expect(screen.getByText("Export CSV")).toBeTruthy();
  fireEvent.click(await screen.findByText("INV-0001"));
  expect(await screen.findByRole("button", { name: "Collect Due" })).toBeTruthy();
  expect(screen.getByText(/Est. Margin/i)).toBeTruthy();
});
