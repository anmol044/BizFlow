// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Inventory from "./Inventory";
import { computeGstPreview, formatQty } from "./gst";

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

function renderInventory(role: "OWNER" | "MANAGER" | "EMPLOYEE") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Inventory businessId="b-1" businessName="Gupta Store" role={role} />
    </QueryClientProvider>,
  );
}

it("computes exact GST Rule 35 previews without float drift", () => {
  const incl18 = computeGstPreview("118", "18", true)!;
  expect(incl18.base).toBe("₹100.00");
  expect(incl18.tax).toBe("₹18.00");
  expect(incl18.cgst).toBe("₹9.00");
  expect(incl18.sgst).toBe("₹9.00");

  const excl5 = computeGstPreview("100", "5", false)!;
  expect(excl5.tax).toBe("₹5.00");
  expect(excl5.final).toBe("₹105.00");

  const inclOdd = computeGstPreview("100", "5", true)!;
  expect(inclOdd.basePaise + inclOdd.taxPaise).toBe(10000n);
  expect(inclOdd.cgstPaise + inclOdd.sgstPaise).toBe(inclOdd.taxPaise);

  expect(formatQty("25.500", "kg")).toBe("25.5 kg");
  expect(formatQty("10.000", "pcs")).toBe("10 pcs");
});

it("shows read-only Stock Check for EMPLOYEE without edit controls", async () => {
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
              itemType: "LOOSE",
              brand: "Unpolished",
              name: "Toor Dal",
              packLabel: "Loose (kg)",
              category: "Pulses",
              barcode: null,
              hsnCode: null,
              baseUnit: "kg",
              currentQty: "25.5",
              mrp: null,
              sellingPrice: "160.00",
              gstRatePct: "0",
              priceIsTaxInclusive: true,
              lowStockThreshold: "5",
              isLowStock: false,
              trackExpiry: false,
              isActive: true,
              createdAt: "2026-12-19T00:00:00Z",
              updatedAt: "2026-12-19T00:00:00Z",
            },
          ],
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  renderInventory("EMPLOYEE");
  expect(await screen.findByText("Stock Check")).toBeTruthy();
  expect(await screen.findByText("25.5 kg")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Add Stock/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /Adjust/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /Edit/i })).toBeNull();
});

it("renders Add Stock drawer with live GST preview for OWNER", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/products")) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url.includes("/catalog/search")) {
        return jsonResponse({
          success: true,
          data: { barcodeMatch: null, items: [] },
        });
      }
      throw new Error("Unexpected URL: " + url);
    }),
  );

  renderInventory("OWNER");
  fireEvent.click(await screen.findByRole("button", { name: /Add Stock/i }));
  fireEvent.click(screen.getByRole("tab", { name: /Loose Item/i }));
  fireEvent.change(screen.getByLabelText(/Selling price \//i), {
    target: { value: "100" },
  });
  fireEvent.click(screen.getByRole("button", { name: "18%" }));
  expect(await screen.findByText(/CGST/i)).toBeTruthy();
});
