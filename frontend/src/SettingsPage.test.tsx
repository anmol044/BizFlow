// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import SettingsPage from "./SettingsPage";
import { api, ApiError } from "./inventory/api";
vi.mock("./inventory/api", async (original) => ({
  ...(await original<typeof import("./inventory/api")>()),
  api: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function show() {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <SettingsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
it.each(["EMPLOYEE", "MANAGER", "OWNER"])(
  "limits settings actions for %s",
  async (role) => {
    vi.mocked(api)
      .mockResolvedValueOnce([{ name: "Tea", id: "s" }])
      .mockResolvedValueOnce({ name: "Tea", role })
      .mockResolvedValue([]);
    show();
    const field = (await screen.findByLabelText(
      "Business name",
    )) as HTMLInputElement;
    expect(field.readOnly).toBe(role !== "OWNER");
    expect(Boolean(screen.queryByText("Add staff without email"))).toBe(
      role === "OWNER",
    );
    expect(Boolean(screen.queryByText("Send invitation"))).toBe(
      role === "OWNER",
    );
    expect(Boolean(screen.queryByText("Team members"))).toBe(
      role !== "EMPLOYEE",
    );
    if (role === "EMPLOYEE")
      expect(api).not.toHaveBeenCalledWith("/businesses/s/members?page=1");
  },
);
it("requests a reset link without asking for a password", async () => {
  vi.mocked(api)
    .mockRejectedValueOnce(new ApiError(401, "INVALID_SESSION"))
    .mockResolvedValue(null);
  show();
  fireEvent.click(await screen.findByText("Forgot password?"));
  expect(screen.queryByLabelText("Password")).toBeNull();
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "shop@example.com" },
  });
  fireEvent.click(screen.getByText("Send reset link"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("/auth/forgot-password", "POST", {
      email: "shop@example.com",
    }),
  );
  expect(await screen.findByText(/If your account exists/)).toBeTruthy();
});

it("signs in with a dedicated username", async () => {
  vi.mocked(api)
    .mockRejectedValueOnce(new ApiError(401, "INVALID_SESSION"))
    .mockResolvedValue([]);
  show();
  fireEvent.change(await screen.findByLabelText("Email or staff username"), {
    target: { value: "counter1" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "test-password-123" },
  });
  fireEvent.click(screen.getByText("Sign in"));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith("/auth/login", "POST", {
      username: "counter1",
      password: "test-password-123",
    }),
  );
});
it("distinguishes managed staff from personal members and clears new passwords", async () => {
  vi.mocked(api)
    .mockResolvedValueOnce([{ name: "Tea", id: "s" }])
    .mockResolvedValueOnce({ name: "Tea", role: "OWNER" })
    .mockResolvedValue([
      {
        role: "EMPLOYEE",
        user: { id: "u", username: "counter1", email: null, name: "Cashier" },
      },
      {
        role: "MANAGER",
        user: { id: "v", email: "manager@example.com", name: "Manager" },
      },
    ]);
  show();
  expect(await screen.findByText("Disable counter1")).toBeTruthy();
  expect(screen.queryByText("Disable manager@example.com")).toBeNull();
  fireEvent.click(screen.getByText("Add staff without email"));
  fireEvent.change(screen.getByLabelText("Staff name"), {
    target: { value: "New cashier" },
  });
  fireEvent.change(screen.getByLabelText("Staff username"), {
    target: { value: "counter2" },
  });
  const field = screen.getAllByLabelText(
    "New staff password",
  )[0] as HTMLInputElement;
  fireEvent.change(field, { target: { value: "test-password-123" } });
  fireEvent.click(screen.getByText("Create staff account"));
  expect(await screen.findByText("Staff account created.")).toBeTruthy();
  expect(api).toHaveBeenCalledWith("/businesses/s/staff", "POST", {
    name: "New cashier",
    role: "EMPLOYEE",
    username: "counter2",
    password: "test-password-123",
  });
  expect(field.value).toBe("");
});
