// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { ReceiptTools } from "./ReceiptTools";
import type { Invoice } from "./History";
import { shareText, whatsappLink } from "./shareReceipt";
const bill: Invoice = {
  id: "s",
  number: "BF-010",
  status: "Partial",
  createdAt: "2026-05-10T00:00:00Z",
  customer: "Private customer",
  total: "10.01",
  paid: "5.00",
  due: "5.01",
  dueDate: "2026-05-20",
  seller: "Tea & Spice",
  sellerPhone: "9876543210",
  sellerGstin: null,
  address: "Market",
  receiptTagline: "Daily essentials",
  receiptFooter: "Thank you",
  cashChange: "0.00",
  reason: null,
  cancelledAt: null,
  amountWords: "Rupees Ten and One Paisa Only",
  items: [
    {
      name: "Tea #1",
      sku: "T1",
      price: "10.01",
      unit: "pack",
      quantity: "1",
      taxRate: "0",
      tax: "0.00",
      discount: "0.00",
      amount: "10.01",
    },
  ],
  payments: [
    {
      id: "p",
      createdAt: "2026-05-10T00:00:00Z",
      method: "UPI",
      amount: "5.00",
    },
  ],
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function show() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ReceiptTools bill={bill} path="/test" />
    </QueryClientProvider>,
  );
}
it("switches the preview and print copy to the chosen paper size", () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  show();
  const paper = screen.getByRole("article", { name: "Invoice preview" });
  expect(paper.textContent).toContain(bill.amountWords);
  expect(paper.textContent).toContain("Due by 2026-05-20");
  expect(paper.getAttribute("data-paper")).toBe("A4");
  for (const width of ["58", "80"]) {
    fireEvent.click(screen.getByText(width + " mm"));
    expect(paper.getAttribute("data-paper")).toBe(width);
    expect(
      document
        .querySelector(".receipt-print article")
        ?.getAttribute("data-paper"),
    ).toBe(width);
  }
  fireEvent.click(screen.getByText("Print"));
  expect(print).toHaveBeenCalledOnce();
});
it("keeps sharing manual and correctly encodes the reviewed message", () => {
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  show();
  const dialog = document.querySelector("dialog")!;
  dialog.showModal = () => dialog.setAttribute("open", "");
  fireEvent.click(screen.getByText("Share receipt", { selector: "button" }));
  expect(open).not.toHaveBeenCalled();
  const text = shareText(bill);
  expect(text).not.toContain(bill.customer);
  expect(text).not.toContain(bill.sellerPhone);
  expect(text).toContain("Due ₹5.01");
  expect(new URL(whatsappLink(text)).searchParams.get("text")).toBe(text);
  fireEvent.click(screen.getByText("Open WhatsApp"));
  expect(open).toHaveBeenCalledWith(
    whatsappLink(text),
    "_blank",
    "noopener,noreferrer",
  );
});
it("keeps the totals on long summaries and suppresses payment requests after cancellation", () => {
  const long = shareText({
    ...bill,
    items: Array(50).fill({ ...bill.items[0], name: "Rice".repeat(25) }),
  });
  expect(long).toContain("more items");
  expect(long).toContain("Total ₹10.01");
  const cancelled = shareText({
    ...bill,
    cancelledAt: bill.createdAt,
    status: "Cancelled",
    paid: "0.00",
    due: "0.00",
  });
  expect(cancelled).toContain("Verify refunds separately");
  expect(cancelled).not.toContain("Due by");
});
