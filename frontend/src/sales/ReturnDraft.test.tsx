// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { vi, it, expect, afterEach } from "vitest";
import { Settlement, Cancellations } from "./AfterSale";
import {
  waitFor,
  render,
  screen,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import { ReturnDraft, validateSelection } from "./ReturnDraft";
vi.mock("../inventory/api", () => ({ api: vi.fn() }));
afterEach(cleanup);
const tea = { name: "Tea", sku: "TEA", quantity: "1.001", unit: "kg" };
it("checks the combined good and damaged quantity in thousandths", () => {
  expect(validateSelection(tea, { good: "1", damaged: "0.001" })).toBe("");
  expect(validateSelection(tea, { good: "1", damaged: "0.002" })).toMatch(
    /exceeds/,
  );
  for (const good of ["-1", "1e1", "0.0001"])
    expect(validateSelection(tea, { good, damaged: "" })).toMatch(/decimal/);
});
it("reviews and edits an exchange without posting", async () => {
  vi.mocked(api).mockResolvedValue({
    items: [
      {
        id: "1",
        name: "Mint",
        sku: "M",
        stock: "3",
        unit: "pack",
        kind: "PACKAGED",
        sellingPrice: "4",
      },
    ],
    total: 1,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReturnDraft
        path="/businesses/test/invoices/1"
        base="/businesses/test/invoices"
        items={[tea]}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Return or exchange"));
  fireEvent.change(screen.getByLabelText("Requested action"), {
    target: { value: "Exchange" },
  });
  fireEvent.change(screen.getByLabelText("Find replacement by name or SKU"), {
    target: { value: "Mint" },
  });
  fireEvent.click(await screen.findByText(/Add Mint/));
  expect(api).toHaveBeenCalledWith(
    "/businesses/test/inventory/products?q=Mint&page=1",
  );
  fireEvent.click(screen.getByText("Select all as good"));
  fireEvent.change(screen.getByLabelText("Damaged (kg)"), {
    target: { value: "0.001" },
  });
  expect(screen.getByRole("alert").textContent).toMatch(/exceeds/);
  fireEvent.change(screen.getByLabelText("Good (kg)"), {
    target: { value: "1" },
  });
  fireEvent.change(screen.getByLabelText("Return reason"), {
    target: { value: "Packaging" },
  });
  vi.mocked(api).mockResolvedValue({
    number: "CN1",
    quote: "q",
    amount: "4",
    applied: "4",
    refund: "0",
    reduced: "0",
    restored: "0",
    collected: "0",
  });
  fireEvent.click(screen.getByText("Review draft"));
  await screen.findByText("Confirm and issue credit note");
  expect(screen.getByText("Exchange review")).toBeTruthy();
  expect(screen.getByText(/Good 1 kg/)).toBeTruthy();
  fireEvent.click(screen.getByText("Edit draft"));
  expect(screen.getByDisplayValue("Packaging")).toBeTruthy();
  fireEvent.click(screen.getByText("Clear quantities"));
  expect(screen.getByText("Review draft").hasAttribute("disabled")).toBe(true);
});

it("posts only after explicit confirmation and keeps the same key on retry", async () => {
  vi.mocked(api)
    .mockReset()
    .mockResolvedValueOnce({
      amount: "7",
      quote: "verified",
      applied: "0",
      reduced: "2",
      restored: "0",
      collected: "0",
      refund: "5",
    })
    .mockRejectedValueOnce(new Error("lost reply"))
    .mockResolvedValueOnce({});
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Settlement
        path="/invoice/returns"
        edit={() => {}}
        input={{
          items: [],
          replacements: [],
          method: "CASH",
          reason: "Damaged",
        }}
      />
    </QueryClientProvider>,
  );
  const button = await screen.findByText("Confirm and issue credit note");
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(button);
  await screen.findByText("lost reply");
  fireEvent.click(button);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
  expect(vi.mocked(api).mock.calls[1]).toEqual(vi.mocked(api).mock.calls[2]);
  expect(api).toHaveBeenLastCalledWith(
    "/invoice/returns",
    "POST",
    expect.objectContaining({
      quote: "verified",
      requestId: expect.any(String),
    }),
  );
});
it("allows staff to request cancellation without exposing decision controls", async () => {
  vi.mocked(api).mockReset().mockResolvedValue({});
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Cancellations path="/invoice" manage={false} eligible rows={[]} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("Request cancellation"));
  fireEvent.change(screen.getByLabelText("Cancellation reason"), {
    target: { value: "Wrong order" },
  });
  fireEvent.click(screen.getByText("Submit request"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("/invoice/cancellations", "POST", {
      reason: "Wrong order",
    }),
  );
  expect(screen.queryByText("Approve cancellation")).toBeNull();
});
