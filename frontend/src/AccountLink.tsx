import { useState } from "react";
const token = new URLSearchParams(location.hash.slice(1)).get("token");
const reset = location.pathname === "/reset-password";
export default function AccountLink() {
  const [register, setRegister] = useState(false),
    [message, update] = useState(""),
    [busy, setBusy] = useState(false),
    [done, finish] = useState(false);
  async function post(action: string, data: object) {
    const result = await fetch(
      (import.meta.env.VITE_API_URL ?? "") + "/api/v1/auth/" + action,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      },
    );
    if (!result.ok)
      throw Error(
        result.status === 409
          ? "Account already exists. Sign in instead."
          : result.status === 401
            ? "Check your sign-in details."
            : "Check your details or request a new link.",
      );
  }
  return (
    <section className="mx-auto mt-12 max-w-md">
      <h2>BizFlow · {reset ? "Reset password" : "Accept invitation"}</h2>
      {!token ? (
        <p>Open the full link from your email.</p>
      ) : done ? (
        <p role="status">
          {reset
            ? "Your password has been changed."
            : "You have joined the business."}
        </p>
      ) : (
        <>
          <form
            className="mt-5 grid h-auto w-full gap-4 p-0"
            onSubmit={async (e) => {
              e.preventDefault();
              const values = new FormData(e.currentTarget),
                email = values.get("email"),
                password = String(values.get("password"));
              if (new TextEncoder().encode(password).length > 72)
                return update("Use a password of at most 72 bytes.");
              setBusy(true);
              try {
                if (reset) await post("reset-password", { password, token });
                else {
                  if (register)
                    await post("register", {
                      email,
                      password,
                      name: values.get("name"),
                    });
                  await post("login", { email, password });
                  await post("accept-invitation", { token });
                }
                history.replaceState(null, "", location.pathname);
                finish(true);
              } catch (error) {
                update(
                  error instanceof Error ? error.message : "Try again later.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            {register && (
              <label>
                Name
                <input
                  className="border rounded-lg p-2"
                  name="name"
                  required
                  maxLength={100}
                />
              </label>
            )}
            {!reset && (
              <label>
                Invited email
                <input
                  className="border rounded-lg p-2"
                  name="email"
                  type="email"
                  required
                />
              </label>
            )}
            <label>
              {reset ? "New password" : "Password"} (12+ characters)
              <input
                className="border rounded-lg p-2"
                name="password"
                type="password"
                autoComplete={
                  reset || register ? "new-password" : "current-password"
                }
                minLength={12}
                required
              />
            </label>
            <button className="green p-3 rounded-lg" disabled={busy}>
              {reset
                ? "Change password"
                : register
                  ? "Register and join"
                  : "Sign in and join"}
            </button>
          </form>
          {!reset && (
            <button
              className="mt-4 underline"
              onClick={() => setRegister(!register)}
            >
              {register ? "Use an existing account" : "Create an account"}
            </button>
          )}
          <p role="alert">{message}</p>
        </>
      )}
    </section>
  );
}
