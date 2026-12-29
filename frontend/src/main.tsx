import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
const Page =
  location.pathname === "/"
    ? lazy(() => import("./landing/Landing"))
    : lazy(() => import("./WorkspaceRoot"));
createRoot(document.getElementById("root")!).render(
  <Suspense fallback={<p>Loading BizFlow…</p>}>
    <Page />
  </Suspense>,
);
