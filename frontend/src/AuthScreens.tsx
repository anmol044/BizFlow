import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { LogOut, Store, TrendingUp } from "lucide-react";
import {
  createBusiness,
  errorMessage,
  login,
  register,
  validatePassword,
} from "./api";

function BrandHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="auth-brand">
      <div className="brand">
        <TrendingUp />
        <strong>BizFlow</strong>
      </div>
      <p>{subtitle}</p>
    </div>
  );
}

export function LoginScreen({
  onAuthenticated,
}: {
  onAuthenticated: () => Promise<void>;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const pwError = validatePassword(password);
    if (pwError) return setError(pwError);
    setBusy(true);
    try {
      await login(identifier.trim(), password);
      await onAuthenticated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-card" aria-labelledby="login-heading">
        <BrandHeader subtitle="Sign in to your shop account." />
        <h1 id="login-heading">Sign in</h1>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Email or username</span>
            <input
              name="identifier"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="you@shop.com or cashier1"
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 12 characters"
            />
          </label>
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="auth-footer">
          New shop owner? <Link to="/register">Create an account</Link>
        </p>
      </section>
    </div>
  );
}

export function RegisterScreen({
  onAuthenticated,
}: {
  onAuthenticated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const pwError = validatePassword(password);
    if (pwError) return setError(pwError);
    setBusy(true);
    try {
      await register(name.trim(), email.trim(), password);
      await login(email.trim(), password);
      await onAuthenticated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-card" aria-labelledby="register-heading">
        <BrandHeader subtitle="Create an owner account for your business." />
        <h1 id="register-heading">Create owner account</h1>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Full name</span>
            <input
              name="name"
              type="text"
              autoComplete="name"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Asha Gupta"
            />
          </label>
          <label className="field">
            <span>Email address</span>
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@shop.com"
            />
          </label>
          <label className="field">
            <span>Password (12+ characters)</span>
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 12 characters"
            />
          </label>
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "Creating account…" : "Create account"}
          </button>
        </form>
        <p className="auth-footer">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </section>
    </div>
  );
}

export function CreateShopScreen({
  userName,
  onCreated,
  onLogout,
}: {
  userName: string;
  onCreated: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const input: {
        name: string;
        phone?: string;
        address?: string;
        gstin?: string;
      } = { name: name.trim() };
      if (phone.trim()) input.phone = phone.trim();
      if (address.trim()) input.address = address.trim();
      if (gstin.trim()) input.gstin = gstin.trim().toUpperCase();
      await createBusiness(input);
      await onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-card" aria-labelledby="create-shop-heading">
        <div className="row">
          <div className="brand">
            <Store />
            <strong>BizFlow</strong>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            onClick={() => void onLogout()}
          >
            <LogOut size={15} />
            Logout
          </button>
        </div>
        <h1 id="create-shop-heading">Create your first shop</h1>
        <p className="auth-note">
          Welcome, {userName}. Set up your shop profile to enter the dashboard.
        </p>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Shop name</span>
            <input
              name="name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Gupta Kirana Store"
            />
          </label>
          <label className="field">
            <span>Phone (optional)</span>
            <input
              name="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+919876543210"
            />
          </label>
          <label className="field">
            <span>Address (optional)</span>
            <input
              name="address"
              type="text"
              maxLength={500}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Main Market, Jaipur"
            />
          </label>
          <label className="field">
            <span>GSTIN (optional)</span>
            <input
              name="gstin"
              type="text"
              maxLength={15}
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              placeholder="08ABCDE1234F1Z5"
            />
          </label>
          {error && (
            <p className="alert alert-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? "Creating shop…" : "Create shop"}
          </button>
        </form>
      </section>
    </div>
  );
}
