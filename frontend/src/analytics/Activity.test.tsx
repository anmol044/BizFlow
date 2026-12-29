// @vitest-environment jsdom
import { it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Availability, Recommendations, type Snapshot } from "./Activity";
afterEach(cleanup);
const data: Snapshot = {
  days: 30,
  generatedAt: "2026-12-19T10:00:00Z",
  stock: { total: 0, healthy: 0, out: 0, low: 0 },
  categories: [],
  notes: [],
  trend: [],
  outstanding: 0,
  overdue: 0,
};
it("does not fabricate a health percentage for an empty shop", () => {
  render(
    <MemoryRouter>
      <Availability data={data} />
    </MemoryRouter>,
  );
  expect(screen.getByText("—")).toBeTruthy();
});
it("reports the share above minimum and links to inventory", () => {
  render(
    <MemoryRouter>
      <Availability
        data={{ ...data, stock: { total: 4, healthy: 3, low: 1, out: 0 } }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText("75%")).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toBe("/inventory");
});
it("includes the reason, evidence, date and priority in recommendations", () => {
  render(
    <MemoryRouter>
      <Recommendations
        data={{
          ...data,
          notes: [
            {
              id: "tea",
              reason: "Tea is low",
              evidence: "1 kg left",
              priority: "High",
              action: "Check inventory",
              path: "/inventory",
            },
          ],
        }}
      />
    </MemoryRouter>,
  );
  for (const text of ["Tea is low", "1 kg left", "High priority", /2026/])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.getByRole("link").textContent).toContain("Check inventory");
});
