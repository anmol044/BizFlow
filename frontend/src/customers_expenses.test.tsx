// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Customers from "./Customers";
import Expenses from "./Expenses";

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

it("shows Collect only for owing customers and hides Edit/Deactivate for EMPLOYEE", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/customers/c-1")) {
        return jsonResponse({
          success: true,
          data: {
            customer: {
              id: "c-1",
              name: "Sita Devi",
              phone: "9876543210",
              currentBalance: "150.00",
              isActive: true,
              createdAt: "2026-12-19T00:00:00Z",
              updatedAt: "2026-12-19T00:00:00Z",
            },
            ledger: [],
          },
        });
      }
      if (url.includes("/customers")) {
        return jsonResponse({
          success: true,
          data: {
            customers: [
              {
                id: "c-1",
                name: "Sita Devi",
                phone: "9876543210",
                currentBalance: "150.00",
              },
              {
                id: "c-2",
                name: "Mohan",
                phone: null,
                currentBalance: "0.00",
              },
            ],
            summary: { totalPending: "150.00", debtorsCount: 1 },
          },
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  wrap(<Customers businessId="b-1" businessName="Gupta Store" role="EMPLOYEE" />);
  expect(await screen.findByText("Sita Devi")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Collect" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Collect" }));
  expect(await screen.findByText(/WhatsApp Reminder/i)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Deactivate" })).toBeNull();
});

it("hides date range filters and Void button for EMPLOYEE in Expenses", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      jsonResponse({
        success: true,
        data: {
          expenses: [
            {
              id: "e-1",
              businessId: "b-1",
              amount: "50.00",
              category: "TEA_SNACKS",
              paymentMethod: "CASH",
              note: "Tea",
              incurredAt: "2026-12-19T04:00:00Z",
              isVoided: false,
              voidReason: null,
              voidedAt: null,
              createdBy: { id: "u-1", name: "Ravi", loginId: "ravi" },
              voidedBy: null,
              createdAt: "2026-12-19T04:00:00Z",
            },
          ],
          summary: {
            totalAmount: "50.00",
            cashTotal: "50.00",
            digitalTotal: "0.00",
            count: 1,
          },
        },
      }),
    ),
  );

  const { unmount } = wrap(
    <Expenses businessId="b-1" businessName="Gupta Store" role="EMPLOYEE" />,
  );
  expect(await screen.findByText("Tea")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "7 Days" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Void" })).toBeNull();
  unmount();

  wrap(<Expenses businessId="b-1" businessName="Gupta Store" role="OWNER" />);
  expect(await screen.findByRole("button", { name: "7 Days" })).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Void" })).toBeTruthy();
});
