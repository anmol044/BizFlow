// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { api } from "../inventory/api";
import { Collections } from "./Customers";
vi.mock("../inventory/api", () => ({ api: vi.fn() }));
it("shows separate same-name invoices and switches between outstanding and named records", async () => {
  const rows = ["BF-1", "BF-2"].map((number) => ({
    number,
    id: number,
    customer: "Sam",
    total: "7.05",
    due: "4.25",
    status: "Partial",
    createdAt: "2026-12-18",
  }));
  vi.mocked(api).mockResolvedValue({ count: 2, rows });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Collections businessId="demo" />
    </QueryClientProvider>,
  );
  expect(await screen.findAllByText("Sam")).toHaveLength(2);
  expect(screen.getAllByText("Due ₹4.25")).toHaveLength(2);
  expect(api).toHaveBeenCalledWith(
    "/businesses/demo/invoices?scope=outstanding&page=1&q=",
  );
  fireEvent.click(screen.getByText("All named invoices"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "/businesses/demo/invoices?scope=named&page=1&q=",
    ),
  );
});
