import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import "./index.css";
import App from "./App";
import AccountLink from "./AccountLink";
const client = new QueryClient();
export default function WorkspaceRoot() {
  return (
    <BrowserRouter>
      <QueryClientProvider client={client}>
        {["/reset-password", "/accept-invitation"].includes(
          location.pathname,
        ) ? (
          <AccountLink />
        ) : (
          <App />
        )}
      </QueryClientProvider>
    </BrowserRouter>
  );
}
