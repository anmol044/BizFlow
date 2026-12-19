// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Billing from "./Billing";
import { computeBillTotals, formatPaise } from "./gst";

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

it("matches backend proportional discount and GST Rule 35 math", () => {
  const res = computeBillTotals(
    [
      {
        unitPrice: "118.00",
        qty: "1",
        gstRatePct: "18",
        priceIsTaxInclusive: true,
      },
      {
        unitPrice: "100.00",
        qty: "1",
        gstRatePct: "5",
        priceIsTaxInclusive: false,
      },
    ],
    "10.00",
  );
  expect(formatPaise(res.subtotalPaise)).toBe("₹218.00");
  expect(formatPaise(res.discountPaise)).toBe("₹10.00");
  expect(res.lines[0].discountPaise + res.lines[1].discountPaise).toBe(1000n);
  expect(formatPaise(res.grandTotalPaise)).toBe("₹212.77");
});

it("adds product to cart, updates qty inline, and enforces Udhaar customer selection", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/products")) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: "p-1",
              businessId: "b-1",
              catalogVariantId: null,
              itemType: "PACKAGED",
              brand: "Parle",
              name: "Parle-G",
              packLabel: "100 g",
              category: "Biscuits",
              barcode: "8909990000011",
              hsnCode: null,
              baseUnit: "pcs",
              currentQty: "10",
              mrp: "10.00",
              sellingPrice: "10.00",
              gstRatePct: "5",
              priceIsTaxInclusive: true,
              lowStockThreshold: "2",
              isLowStock: false,
              trackExpiry: false,
              isActive: true,
              createdAt: "2026-12-19T00:00:00Z",
              updatedAt: "2026-12-19T00:00:00Z",
            },
          ],
        });
      }
      if (url.includes("/customers")) {
        return jsonResponse({
          success: true,
          data: {
            customers: [],
            summary: { totalPending: "0.00", debtorsCount: 0 },
          },
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Billing businessId="b-1" businessName="Gupta Store" />
    </QueryClientProvider>,
  );

  fireEvent.click(await screen.findByText(/Parle-G/i));
  fireEvent.click(screen.getByRole("button", { name: "Increase Parle-G" }));
  expect((await screen.findAllByText("₹20.00")).length).toBeGreaterThanOrEqual(
    1,
  );

  fireEvent.click(screen.getByRole("button", { name: "Proceed to Payment" }));
  fireEvent.click(await screen.findByRole("button", { name: "Udhaar" }));
  expect(
    await screen.findByText(/Customer required for Udhaar/i),
  ).toBeTruthy();
  const completeBtn = screen.getByRole("button", {
    name: "Complete Bill",
  }) as HTMLButtonElement;
  expect(completeBtn.disabled).toBe(true);
});
