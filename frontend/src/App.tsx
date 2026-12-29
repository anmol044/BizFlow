import { lazy, Suspense, useRef, useState } from "react";
import { Link, NavLink, Routes, Route, useLocation } from "react-router-dom";
import {
  Banknote,
  BookOpen,
  TrendingUp,
  LayoutDashboard,
  Receipt,
  Package,
  Users,
  Truck,
  ShoppingBag,
  Wallet,
  ChartColumn,
  Sparkles,
  Settings,
  LogOut,
  PanelLeft,
  Menu,
  X,
} from "lucide-react";

import { Logout } from "./inventory/Workspace";
const SettingsPage = lazy(() => import("./SettingsPage"));
const Inventory = lazy(() => import("./inventory/Inventory"));
const Sales = lazy(() => import("./sales/Sales"));
const Operations = lazy(() => import("./operations/Operations"));
const Customers = lazy(() => import("./operations/Customers"));
const Galla = lazy(() => import("./analytics/Galla"));
const Accounting = lazy(() => import("./analytics/Books"));
const Activity = lazy(() => import("./analytics/Activity"));
const links = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["sales", "Sales & Billing", Receipt],
  ["inventory", "Inventory", Package],
  ["customers", "Customers", Users],
  ["suppliers", "Suppliers", Truck],
  ["purchases", "Purchases", ShoppingBag],
  ["expenses", "Expenses", Wallet],
  ["galla", "Cash closing", Banknote],
  ["accounting", "Accounting", BookOpen],
  ["analytics", "Analytics", ChartColumn],
  ["insights", "Smart Insights", Sparkles],
  ["settings", "Settings", Settings],
  ["logout", "Logout", LogOut],
] as const;
function Sidebar({ close }: { close?: () => void }) {
  const [mini, toggle] = useState(false);
  return (
    <aside className={mini ? "mini" : ""}>
      <div className="brand">
        <TrendingUp />
        <strong>BizFlow</strong>
        <button
          aria-label={
            close ? "Close menu" : mini ? "Expand sidebar" : "Collapse sidebar"
          }
          onClick={close ?? (() => toggle(!mini))}
        >
          {close ? <X /> : <PanelLeft />}
        </button>
      </div>
      <nav>
        {links.map(([path, label, Icon]) => (
          <NavLink
            key={path}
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
      <section className="promo">
        <Sparkles />
        <h2>Smart Business Insights</h2>
        <p>Spot trends in your shop.</p>
        <Link onClick={close} to="/insights">
          Explore Insights
        </Link>
      </section>
    </aside>
  );
}
export default function App() {
  const current = useLocation();
  const drawer = useRef<HTMLDialogElement>(null);
  return (
    <div className="shell">
      <Sidebar />
      <dialog
        aria-label="Navigation menu"
        ref={drawer}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <Sidebar close={() => drawer.current?.close()} />
      </dialog>
      <main>
        <header className="row">
          <button
            className="mobile"
            aria-label="Open menu"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu />
          </button>
          <Link className="home-brand" to="/dashboard">
            BizFlow
          </Link>
          {current.pathname !== "/sales" && (
            <Link className="quick-sale" to="/sales">
              New invoice
            </Link>
          )}{" "}
        </header>
        <Routes>
          <Route
            path="/galla"
            element={
              <Suspense fallback={<section>Loading cash count...</section>}>
                <Galla />
              </Suspense>
            }
          />
          <Route
            path="/accounting"
            element={
              <Suspense fallback={<section>Loading books…</section>}>
                <Accounting />
              </Suspense>
            }
          />
          {(["dashboard", "analytics", "insights"] as const).map((page) => (
            <Route
              key={page}
              path={"/" + page}
              element={
                <Suspense fallback={<section>Loading business…</section>}>
                  <Activity page={page} />
                </Suspense>
              }
            />
          ))}{" "}
          <Route
            path="/inventory"
            element={
              <Suspense fallback={<section>Loading inventory…</section>}>
                <Inventory />
              </Suspense>
            }
          />
          <Route
            path="/sales"
            element={
              <Suspense fallback={<section>Loading billing…</section>}>
                <Sales />
              </Suspense>
            }
          />
          <Route
            path="/customers"
            element={
              <Suspense fallback={<section>Loading customers…</section>}>
                <Customers />
              </Suspense>
            }
          />
          {(["suppliers", "purchases", "expenses"] as const).map((page) => (
            <Route
              key={page}
              path={"/" + page}
              element={
                <Suspense fallback={<section>Loading…</section>}>
                  <Operations key={page} page={page} />
                </Suspense>
              }
            />
          ))}{" "}
          <Route path="/logout" element={<Logout />} />
          <Route
            path="/settings"
            element={
              <Suspense fallback={<section>Loading settings…</section>}>
                <SettingsPage />
              </Suspense>
            }
          />{" "}
          <Route
            path="*"
            element={
              <Link to="/dashboard">Page unavailable. Return to dashboard</Link>
            }
          />
        </Routes>
      </main>
    </div>
  );
}
