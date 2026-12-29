import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api, ApiError } from "./api";
import "./inventory.css";
type Business = { id: string; name: string };
export function Logout() {
  const cache = useQueryClient();
  const action = useMutation({
    mutationFn: () => api("/auth/logout", "POST"),
    onSuccess: () => cache.clear(),
  });
  return (
    <section>
      <h2>{action.isSuccess ? "Signed out" : "End your BizFlow session?"}</h2>
      {action.isError && (
        <p role="alert">Unable to sign out. Check your connection.</p>
      )}
      {!action.isSuccess && (
        <button
          className="green rounded-lg p-3 my-3"
          disabled={action.isPending}
          onClick={() => action.mutate()}
        >
          Sign out
        </button>
      )}{" "}
      <Link to="/inventory">Return to inventory</Link>
    </section>
  );
}
function SignIn({ ready }: { ready: () => void }) {
  const [register, change] = useState(
    () => new URLSearchParams(location.search).get("register") === "1",
  );
  const [forgot, reset] = useState(false);
  const recovery = useMutation({
    mutationFn: (email: string) =>
      api("/auth/forgot-password", "POST", { email }),
  });
  const login = useMutation({
    mutationFn: async (fields: FormData) => {
      const email = fields.get("email"),
        password = fields.get("password");
      if (register)
        await api("/auth/register", "POST", {
          email,
          password,
          name: fields.get("name"),
        });
      await api(
        "/auth/login",
        "POST",
        String(email).includes("@")
          ? { email, password }
          : { username: email, password },
      );
    },
    onSuccess: ready,
  });
  return (
    <section className="access">
      {forgot ? (
        <>
          <h2>Reset your password</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recovery.mutate(
                String(new FormData(e.currentTarget).get("email")),
              );
            }}
          >
            <label>
              Email
              <input type="email" autoComplete="email" name="email" required />
            </label>
            <button disabled={recovery.isPending} className="primary">
              Send reset link
            </button>
            {recovery.error && <p role="alert">{recovery.error.message}</p>}
            {recovery.isSuccess && (
              <p role="status">
                If your account exists, check your email for the reset link.
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                reset(false);
                recovery.reset();
              }}
            >
              Back to sign in
            </button>
          </form>
        </>
      ) : (
        <>
          <h2>{register ? "Create your account" : "Sign in to BizFlow"}</h2>
          <p>Access your business workspace.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              login.mutate(new FormData(e.currentTarget));
            }}
          >
            {register && (
              <label>
                Name
                <input name="name" required maxLength={100} />
              </label>
            )}
            <label>
              {register ? "Email" : "Email or staff username"}
              <input
                type={register ? "email" : "text"}
                name="email"
                required
                autoComplete={register ? "email" : "username"}
                autoCapitalize="none"
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={register ? "new-password" : "current-password"}
                minLength={12}
                required
              />
            </label>
            <small>Use at least 12 characters and at most 72 bytes.</small>
            {login.error && <p role="alert">{login.error.message}</p>}
            <button className="primary" disabled={login.isPending}>
              {register ? "Create account" : "Sign in"}
            </button>
            <button
              type="button"
              onClick={() => {
                change(!register);
                login.reset();
              }}
            >
              {register ? "Already registered? Sign in" : "Create an account"}
            </button>
            {!register && (
              <button type="button" onClick={() => reset(true)}>
                Forgot password?
              </button>
            )}
          </form>
        </>
      )}
    </section>
  );
}
export default function Workspace({
  children,
  title = "Inventory",
}: {
  title?: string;
  children: (id: string) => React.ReactNode;
}) {
  const cache = useQueryClient();
  const [selected, select] = useState(
    () => cache.getQueryData<string>(["selectedBusiness"]) ?? "",
  );
  const list = useQuery({
    queryKey: ["shops"],
    queryFn: async () => {
      const all: Business[] = [];
      for (let page = 1; ; page++) {
        const rows = await api<Business[]>(
          "/businesses?limit=100&page=" + page,
        );
        all.push(...rows);
        if (rows.length < 100) return all;
      }
    },
    retry: false,
    gcTime: 0,
  });
  const create = useMutation({
    mutationFn: (name: string) =>
      api<Business>("/businesses", "POST", { name }),
    onSuccess: (shop) => {
      cache.setQueryData(["selectedBusiness"], shop.id);
      select(shop.id);
      void list.refetch();
    },
  });
  const active =
    list.data?.find((shop) => shop.id === selected) ?? list.data?.[0];
  return (
    <div className="inventory">
      {list.isPending ? (
        <section>Loading businesses…</section>
      ) : list.error ? (
        list.error instanceof ApiError && list.error.status === 401 ? (
          <SignIn
            ready={() => {
              cache.removeQueries({ queryKey: ["inventory"] });
              void list.refetch();
            }}
          />
        ) : (
          <section role="alert">
            Couldn’t reach the API.{" "}
            <button onClick={() => list.refetch()}>Retry</button>
          </section>
        )
      ) : !active ? (
        <section className="access">
          <h2>Set up your business</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(String(new FormData(e.currentTarget).get("name")));
            }}
          >
            <label>
              Business name
              <input name="name" required maxLength={120} />
            </label>
            {create.error && <p role="alert">{create.error.message}</p>}
            <button disabled={create.isPending} className="primary">
              Create business
            </button>
          </form>
        </section>
      ) : (
        <>
          <div
            className={title === "Dashboard" ? "row dashboard-title" : "row"}
          >
            <h1>{title}</h1>
            <select
              aria-label="Business"
              value={active.id}
              onChange={(e) => {
                cache.setQueryData(["selectedBusiness"], e.target.value);
                select(e.target.value);
              }}
            >
              {list.data?.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </select>
          </div>
          <div key={active.id}>{children(active.id)}</div>
        </>
      )}
    </div>
  );
}
