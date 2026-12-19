import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Routes,
  Route,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  TrendingUp,
  LayoutDashboard,
  Receipt,
  Package,
  Users,
  Truck,
  ShoppingBag,
  BookOpen,
  Wallet,
  ChartColumn,
  Sparkles,
  Settings,
  LogOut,
  PanelLeft,
  Menu,
  X,
  Search,
  Bell,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { OwnerHome, ManagerHome, StaffHome } from "./Home";
import TeamStaff from "./TeamStaff";
import Inventory from "./Inventory";
import Billing from "./Billing";
import Customers from "./Customers";
import Expenses from "./Expenses";
import Invoices from "./Invoices";
import Purchases from "./Purchases";
import Books from "./Books";
import { CreateShopScreen, LoginScreen, RegisterScreen } from "./AuthScreens";
import {
  errorMessage,
  loadSession,
  logout,
  type AuthUser,
  type Role,
} from "./api";

type NavEntry = readonly [path: string, label: string, icon: LucideIcon];

const ownerLinks: NavEntry[] = [
  ["", "Dashboard", LayoutDashboard],
  ["sales", "Sales & Billing", Receipt],
  ["invoices", "Invoices", Receipt],
  ["inventory", "Inventory", Package],
  ["customers", "Customers", Users],
  ["suppliers", "Suppliers", Truck],
  ["purchases", "Purchases", ShoppingBag],
  ["books", "Books", BookOpen],
  ["expenses", "Expenses", Wallet],
  ["analytics", "Analytics", ChartColumn],
  ["insights", "Smart Insights", Sparkles],
  ["team", "Team & Staff", UserCog],
  ["settings", "Settings", Settings],
];

const managerLinks: NavEntry[] = ownerLinks.filter(
  ([path]) => path !== "settings" && path !== "books",
);

const employeeLinks: NavEntry[] = [
  ["", "Home", LayoutDashboard],
  ["billing", "Billing", Receipt],
  ["invoices", "My Bills Today", Receipt],
  ["inventory", "Stock Check", Package],
  ["expenses", "Daily Expenses", Wallet],
  ["customers", "Customers", Users],
];

function navForRole(role: Role): NavEntry[] {
  if (role === "OWNER") return ownerLinks;
  if (role === "MANAGER") return managerLinks;
  return employeeLinks;
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "BF";
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] || name;
}

function Sidebar({
  role,
  onLogout,
  close,
}: {
  role: Role;
  onLogout: () => Promise<void>;
  close?: () => void;
}) {
  const [mini, toggle] = useState(false);
  const items = navForRole(role);
  return (
    <aside className={mini ? "mini" : ""}>
      <div className="brand">
        <TrendingUp />
        <strong>BizFlow</strong>
        <button
          type="button"
          aria-label={
            close ? "Close menu" : mini ? "Expand sidebar" : "Collapse sidebar"
          }
          onClick={close ?? (() => toggle(!mini))}
        >
          {close ? <X /> : <PanelLeft />}
        </button>
      </div>
      <nav aria-label="Main navigation">
        {items.map(([path, label, Icon]) => (
          <NavLink
            key={path}
            end={path === ""}
            title={label}
            aria-label={label}
            to={"/" + path}
            onClick={close}
          >
            <Icon />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      {role !== "EMPLOYEE" && (
        <section className="promo">
          <Sparkles />
          <h2>Smart Business Insights</h2>
          <p>Spot trends in your shop.</p>
          <Link onClick={close} to="/insights">
            Explore Insights
          </Link>
        </section>
      )}
      <button
        type="button"
        className="logout-btn"
        title="Logout"
        aria-label="Logout"
        onClick={() => {
          close?.();
          void onLogout();
        }}
      >
        <LogOut />
        <span>Logout</span>
      </button>
    </aside>
  );
}

function PlaceholderPage({
  title,
  message,
  backLabel = "Back to dashboard",
}: {
  title: string;
  message: string;
  backLabel?: string;
}) {
  return (
    <section>
      <h2>{title}</h2>
      <p className="mt-2">{message}</p>
      <Link className="inline-block mt-4 underline" to="/">
        ← {backLabel}
      </Link>
    </section>
  );
}

export default function App() {
  const drawer = useRef<HTMLDialogElement>(null);
  const [query, search] = useState("");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [selectedShopId, setSelectedShopId] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const refreshUser = useCallback(async () => {
    setSessionError("");
    const current = await loadSession();
    setUser(current);
    if (current?.businesses.length) {
      setSelectedShopId((prev) =>
        current.businesses.some((b) => b.id === prev)
          ? prev
          : current.businesses[0].id,
      );
    }
    setChecking(false);
  }, []);

  useEffect(() => {
    let active = true;
    loadSession()
      .then((current) => {
        if (!active) return;
        setUser(current);
        if (current?.businesses.length) {
          setSelectedShopId(current.businesses[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setSessionError(errorMessage(err, "Unable to reach the server."));
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAuthenticated = useCallback(async () => {
    await refreshUser();
    navigate("/", { replace: true });
  }, [navigate, refreshUser]);

  const handleLogout = useCallback(async () => {
    try {
      await logout();
    } catch {
      // Clear local session state even if cookie was already revoked.
    }
    queryClient.clear();
    setUser(null);
    setSelectedShopId("");
    search("");
    navigate("/login", { replace: true });
  }, [navigate, queryClient]);

  if (checking) {
    return (
      <div className="auth-shell">
        <section className="auth-card" role="status">
          <p>Checking your session…</p>
        </section>
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="auth-shell">
        <section className="auth-card" role="alert">
          <h1>Could not load BizFlow</h1>
          <p className="alert alert-error mt-3">{sessionError}</p>
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={() => {
              setChecking(true);
              void refreshUser().catch((err) => {
                setSessionError(errorMessage(err));
                setChecking(false);
              });
            }}
          >
            Retry
          </button>
        </section>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route
          path="/register"
          element={<RegisterScreen onAuthenticated={handleAuthenticated} />}
        />
        <Route
          path="*"
          element={<LoginScreen onAuthenticated={handleAuthenticated} />}
        />
      </Routes>
    );
  }

  if (!user.businesses.length) {
    return (
      <CreateShopScreen
        userName={user.name}
        onCreated={handleAuthenticated}
        onLogout={handleLogout}
      />
    );
  }

  const activeShop =
    user.businesses.find((b) => b.id === selectedShopId) ?? user.businesses[0];
  const role = activeShop.role;
  const isEmployee = role === "EMPLOYEE";
  const managementLinks = navForRole(role).filter(
    ([path]) =>
      path !== "" &&
      path !== "team" &&
      path !== "inventory" &&
      path !== "sales" &&
      path !== "customers" &&
      path !== "expenses" &&
      path !== "invoices" &&
      path !== "purchases" &&
      path !== "suppliers" &&
      path !== "books",
  );

  return (
    <div className="shell">
      <Sidebar role={role} onLogout={handleLogout} />
      <dialog
        ref={drawer}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <Sidebar
          role={role}
          onLogout={handleLogout}
          close={() => drawer.current?.close()}
        />
      </dialog>
      <main>
        <header className="row">
          <button
            type="button"
            className="mobile"
            aria-label="Open menu"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu />
          </button>
          <h1>
            <small>
              {isEmployee ? "Staff workspace ·" : "Welcome back,"}{" "}
              {activeShop.name}
            </small>
            {firstName(user.name)}
          </h1>
          {user.businesses.length > 1 && (
            <select
              aria-label="Active shop"
              value={activeShop.id}
              onChange={(e) => setSelectedShopId(e.target.value)}
            >
              {user.businesses.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name} ({shop.role})
                </option>
              ))}
            </select>
          )}
          {!isEmployee && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  document.getElementById("transactions")?.scrollIntoView();
                }}
              >
                <Search size={17} />
                <input
                  type="search"
                  aria-label="Search transactions"
                  placeholder="Search transactions…"
                  maxLength={100}
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    if (location.pathname !== "/") navigate("/");
                  }}
                />
              </form>
              <details>
                <summary aria-label="Notifications">
                  <Bell size={20} />
                </summary>
                <section>
                  Check live low-stock alerts on Home.
                  <br />
                  <Link to="/inventory">View inventory ↗</Link>
                </section>
              </details>
            </>
          )}
          <span className="avatar" title={`${user.name} (${role})`}>
            {initials(user.name)}
          </span>
        </header>

        {isEmployee ? (
          <Routes>
            <Route
              path="/"
              element={
                <StaffHome
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                />
              }
            />
            <Route
              path="/billing"
              element={
                <Billing
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                />
              }
            />
            <Route
              path="/invoices"
              element={
                <Invoices
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/inventory"
              element={
                <Inventory
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/expenses"
              element={
                <Expenses
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/customers"
              element={
                <Customers
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="*"
              element={
                <PlaceholderPage
                  title="Page unavailable"
                  message="This page is not available for staff accounts."
                  backLabel="Back to Billing"
                />
              }
            />
          </Routes>
        ) : (
          <Routes>
            <Route
              path="/"
              element={
                role === "OWNER" ? (
                  <OwnerHome
                    businessId={activeShop.id}
                    businessName={activeShop.name}
                  />
                ) : (
                  <ManagerHome
                    businessId={activeShop.id}
                    businessName={activeShop.name}
                  />
                )
              }
            />
            <Route
              path="/sales"
              element={
                <Billing
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                />
              }
            />
            <Route
              path="/customers"
              element={
                <Customers
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/expenses"
              element={
                <Expenses
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/team"
              element={
                <TeamStaff
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  currentRole={role}
                />
              }
            />
            <Route
              path="/invoices"
              element={
                <Invoices
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/inventory"
              element={
                <Inventory
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/purchases"
              element={
                <Purchases
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  initialTab="BILLS"
                />
              }
            />
            <Route
              path="/suppliers"
              element={
                <Purchases
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  initialTab="SUPPLIERS"
                />
              }
            />
            {role === "OWNER" && (
              <Route
                path="/books"
                element={
                  <Books
                    businessId={activeShop.id}
                    businessName={activeShop.name}
                  />
                }
              />
            )}
            {managementLinks.map(([path, label]) => (
              <Route
                key={path}
                path={path}
                element={
                  <PlaceholderPage
                    title={label}
                    message={
                      path === "settings"
                        ? `Shop settings for ${activeShop.name} are planned for a future phase.`
                        : "Planned for a future phase."
                    }
                  />
                }
              />
            ))}
            <Route
              path="*"
              element={
                <PlaceholderPage
                  title="Page unavailable"
                  message="You do not have access to this page or it does not exist."
                />
              }
            />
          </Routes>
        )}

        <footer>
          {isEmployee
            ? `${activeShop.name} · Staff workspace`
            : `${activeShop.name} · Live data · INR`}
        </footer>
      </main>
    </div>
  );
}
