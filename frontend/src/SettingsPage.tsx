import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Workspace from "./inventory/Workspace";
import { api } from "./inventory/api";
type Shop = {
  role: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
  receiptTagline?: string | null;
  receiptFooter?: string | null;
};
type Member = {
  role: string;
  user: {
    id: string;
    name: string;
    email: string | null;
    username?: string | null;
    disabledAt?: string | null;
  };
};
function StaffForm({ id, user }: { id: string; user?: Member["user"] }) {
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  return (
    <details className="my-3">
      <summary className="list-item w-fit max-w-full wrap-anywhere font-semibold">
        {user
          ? "Reset password for " + user.username
          : "Add staff without email"}
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (
            busy ||
            (user &&
              !window.confirm(
                "Reset password for " +
                  user.username +
                  " and end all sessions?",
              ))
          )
            return;
          setBusy(true);
          setMessage("");
          setError("");
          try {
            await api(
              "/businesses/" + id + "/staff" + (user ? "/" + user.id : ""),
              user ? "PATCH" : "POST",
              Object.fromEntries(new FormData(form)),
            );
            form.reset();
            setMessage(
              user
                ? "Password changed. All sessions ended."
                : "Staff account created.",
            );
            await cache.invalidateQueries({ queryKey: ["members", id] });
          } catch (err) {
            setError(
              err instanceof Error && err.message === "conflict"
                ? "Username taken. Choose another."
                : "Unable to save. Check staff details and try again.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="fields">
          {!user && (
            <>
              <label>
                Staff name
                <input name="name" required maxLength={100} />
              </label>
              <label>
                Staff username
                <input
                  name="username"
                  required
                  autoComplete="off"
                  pattern="[A-Za-z0-9][A-Za-z0-9_.\x2D]{2,31}"
                  title="3-32 characters. Start with a letter or number. Dots, underscores and hyphens allowed."
                />
              </label>
              <label>
                Staff role
                <select name="role">
                  <option value="EMPLOYEE">Employee</option>
                  <option value="MANAGER">Manager</option>
                </select>
              </label>
            </>
          )}
          <label>
            New staff password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={72}
            />
          </label>
        </div>
        <p>Use at least 12 characters, up to 72 bytes. Share privately.</p>
        <button disabled={busy}>
          {user ? "Reset password" : "Create staff account"}
        </button>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
export default function SettingsPage() {
  return (
    <Workspace title="Settings">
      {(id) => <Settings key={id} id={id} />}
    </Workspace>
  );
}
function Settings({ id }: { id: string }) {
  const cache = useQueryClient(),
    base = "/businesses/" + id;
  const [page, go] = useState(1);
  const profile = useQuery({
    queryKey: ["profileBusiness", id],
    queryFn: () => api<Shop>(base),
    gcTime: 0,
    retry: false,
  });
  const shop = profile.data,
    owner = shop?.role === "OWNER",
    manage = owner || shop?.role === "MANAGER";
  const members = useQuery({
    queryKey: ["members", id, page],
    queryFn: () => api<Member[]>(base + "/members?page=" + page),
    enabled: manage,
    gcTime: 0,
    retry: false,
  });
  const action = useMutation({
    mutationFn: ({
      path,
      method,
      body,
    }: {
      path: string;
      method: string;
      body?: object;
    }) => api(base + path, method, body),
    onSuccess: async () => {
      await Promise.all(
        [["shops"], ["profileBusiness", id], ["members", id]].map((queryKey) =>
          cache.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
  if (profile.error)
    return (
      <section role="alert">
        Cannot load business.{" "}
        <button onClick={() => profile.refetch()}>Retry</button>
      </section>
    );
  if (!shop) return <section role="status">Loading business…</section>;
  return (
    <>
      <section>
        <div className="row">
          <h2>Business profile</h2>
          <small>{shop.role}</small>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const body = Object.fromEntries(new FormData(e.currentTarget));
            action.mutate({
              path: "",
              method: "PATCH",
              body: {
                ...body,
                phone: body.phone || null,
                gstin: body.gstin || null,
              },
            });
          }}
        >
          <div className="fields">
            <label>
              Business name
              <input
                name="name"
                defaultValue={shop.name}
                maxLength={120}
                required
                readOnly={!owner}
              />
            </label>
            <label>
              Address
              <input
                name="address"
                defaultValue={shop.address ?? ""}
                maxLength={500}
                readOnly={!owner}
              />
            </label>
          </div>
          <fieldset className="min-w-0">
            <legend className="mb-2 font-semibold">Receipt branding</legend>
            <p className="mb-3">
              These details appear on new receipts. Existing invoices keep their
              original details.
            </p>
            <div className="fields">
              <label>
                Shop phone
                <input
                  type="tel"
                  name="phone"
                  pattern="[+]?[0-9]{7,15}"
                  title="7 to 15 digits and an optional leading plus"
                  readOnly={!owner}
                  defaultValue={shop.phone ?? ""}
                />
              </label>
              <label>
                GSTIN
                <input
                  name="gstin"
                  minLength={15}
                  maxLength={15}
                  readOnly={!owner}
                  defaultValue={shop.gstin ?? ""}
                />
              </label>
              <label>
                Shop tagline
                <input
                  name="receiptTagline"
                  maxLength={80}
                  placeholder="Your neighbourhood grocery store"
                  readOnly={!owner}
                  defaultValue={shop.receiptTagline ?? ""}
                />
              </label>
              <label>
                Receipt footer
                <input
                  name="receiptFooter"
                  maxLength={180}
                  placeholder="Thank you for shopping with us"
                  readOnly={!owner}
                  defaultValue={shop.receiptFooter ?? ""}
                />
              </label>
            </div>
          </fieldset>
          {owner && (
            <button className="primary" disabled={action.isPending}>
              Save profile
            </button>
          )}
        </form>
      </section>
      {manage && (
        <section>
          <h2>Team members</h2>
          {owner && <StaffForm id={id} />}
          {owner && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                action.mutate({
                  path: "/invitations",
                  method: "POST",
                  body: Object.fromEntries(new FormData(e.currentTarget)),
                });
              }}
            >
              <div className="fields">
                <label>
                  Invitation email
                  <input type="email" required name="email" maxLength={254} />
                </label>
                <label>
                  Access
                  <select name="role">
                    <option value="EMPLOYEE">Employee</option>
                    <option value="MANAGER">Manager</option>
                  </select>
                </label>
              </div>
              <button disabled={action.isPending}>Send invitation</button>
            </form>
          )}
          {members.error ? (
            <p role="alert">
              Unable to load team.{" "}
              <button onClick={() => members.refetch()}>Retry</button>
            </p>
          ) : !members.data ? (
            <p role="status">Loading members…</p>
          ) : (
            members.data.map(({ user, role }) => {
              const label = user.username ?? user.email ?? user.name;
              return (
                <div key={user.id} className="row my-4">
                  <div className="min-w-0 break-all">
                    <strong>{user.name}</strong>
                    <p>{label}</p>
                    {user.username && (
                      <p>
                        {user.disabledAt ? "Disabled" : "Active"} staff account
                      </p>
                    )}
                    {owner && user.username && role !== "OWNER" && (
                      <>
                        <button
                          disabled={action.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                user.disabledAt
                                  ? "Enable access for " + label + "?"
                                  : "Disable " +
                                      label +
                                      " and end all sessions?",
                              )
                            )
                              action.mutate({
                                path: "/staff/" + user.id,
                                method: "PATCH",
                                body: { disabled: !user.disabledAt },
                              });
                          }}
                        >
                          {user.disabledAt ? "Enable" : "Disable"} {label}
                        </button>
                        <StaffForm id={id} user={user} />
                      </>
                    )}
                  </div>
                  {owner && role !== "OWNER" ? (
                    <div className="row">
                      <select
                        aria-label={"Role for " + label}
                        disabled={action.isPending}
                        value={role}
                        onChange={(e) => {
                          if (
                            window.confirm(
                              "Change access for " +
                                label +
                                " to " +
                                e.target.value +
                                "?",
                            )
                          )
                            action.mutate({
                              path: "/members/" + user.id,
                              method: "PATCH",
                              body: { role: e.target.value },
                            });
                        }}
                      >
                        <option value="EMPLOYEE">Employee</option>
                        <option value="MANAGER">Manager</option>
                      </select>
                      <button
                        disabled={action.isPending}
                        aria-label={"Remove " + label}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Remove " + label + " from " + shop.name + "?",
                            )
                          )
                            action.mutate({
                              path: "/members/" + user.id,
                              method: "DELETE",
                            });
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <span>{role}</span>
                  )}
                </div>
              );
            })
          )}
          {(page > 1 || members.data?.length === 20) && (
            <div className="row">
              <button disabled={page === 1} onClick={() => go(page - 1)}>
                Previous
              </button>
              {page}
              <button
                disabled={members.data?.length !== 20}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
      {action.error ? (
        <p role="alert">{action.error.message}</p>
      ) : action.isSuccess ? (
        <p role="status">
          {action.variables.path === "/invitations"
            ? "Invitation sent."
            : "Changes saved."}
        </p>
      ) : null}
    </>
  );
}
