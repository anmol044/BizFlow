// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import Starter from "./Starter";
import { BarcodeLookup } from "./Barcode";
import { preview, rupees } from "./preview";
import { productsCsv, parseProducts } from "./csv";
import { PACKAGED_CATALOG, LOOSE_PRESETS } from "./catalog";
afterEach(cleanup);
it("offers the packaged sizes and loose staples without creating stock", () => {
  expect(PACKAGED_CATALOG).toHaveLength(77);
  expect(PACKAGED_CATALOG.flatMap((p) => p.variants)).toHaveLength(226);
  expect(LOOSE_PRESETS).toHaveLength(16);
  const choose = vi.fn();
  render(<Starter choose={choose} />);
  fireEvent.click(screen.getByText(/Starter catalog/));
  const input = screen.getByLabelText("Find a starter product");
  fireEvent.change(input, { target: { value: "parle-g original" } });
  expect(choose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("50 g"));
  fireEvent.click(screen.getByText("100 g"));
  expect(choose.mock.calls[0][0]).toMatchObject({
    unit: "pack",
    packLabel: "50 g",
    mrp: "5.00",
  });
  expect(choose.mock.calls[0][0].sku).not.toBe(choose.mock.calls[1][0].sku);
  fireEvent.change(input, { target: { value: "Loose Cooking Oil" } });
  fireEvent.click(screen.getByText("Per L"));
  expect(choose.mock.calls[2][0].unit).toBe("L");
});
it("keeps leading zeros when reading a barcode", () => {
  const find = vi.fn();
  render(<BarcodeLookup find={find} />);
  fireEvent.change(screen.getByLabelText("Exact barcode"), {
    target: { value: "00123" },
  });
  fireEvent.click(screen.getByText("Look up barcode"));
  expect(find).toHaveBeenCalledWith("00123");
});
it("rounds GST to paise and reconciles base plus tax", () => {
  expect(preview("118", "18", true)).toEqual({
    base: 10000n,
    tax: 1800n,
    total: 11800n,
  });
  expect(preview("100", "18", false)).toEqual(preview("118", "18", true));
  expect(preview("0.10", "5", false)?.tax).toBe(1n);
  expect(preview("0.03", "20", true)).toEqual({ base: 2n, tax: 1n, total: 3n });
  expect(preview("10", "101", false)).toBeNull();
  expect(preview("10.001", "5", false)).toBeNull();
  expect(rupees(12345678n)).toBe("₹1,23,456.78");
});
it("round trips retail metadata and reads the original CSV", () => {
  const row = {
    name: "Tea",
    sku: "P1",
    category: "Food",
    barcode: "012",
    unit: "pack",
    purchasePrice: "12",
    sellingPrice: "15",
    stock: "3",
    minimum: "1",
  };
  const pack = {
    ...row,
    kind: "PACKAGED",
    packLabel: "200 g",
    gstRate: "5",
    gstInclusive: "false",
    mrp: "20",
  };
  expect(parseProducts(productsCsv([pack]))).toEqual([pack]);
  expect(parseProducts(productsCsv([row]))).toEqual([row]);
});
