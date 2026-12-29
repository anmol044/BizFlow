# Architecture
Vite serves a React SPA. React Router maps the dashboard and business modules. Local state owns transient controls. TanStack Query loads live reports and transactions through the credentialed REST client. Keep shared client state in Zustand only when needed.
The modular Node/Express TypeScript backend uses Prisma and PostgreSQL. Legacy dashboard samples are isolated from live routes.
Phase 2 adds backend/src/server.ts for local startup, app.ts for middleware and routing, business.ts for membership-scoped Prisma operations and http.ts for response and error handling.
Phase 2 uses Express middleware, Prisma and PostgreSQL. src/auth.ts manages database-backed sessions. src/server.ts injects SMTP delivery. AccountLink.tsx handles incoming invitation and reset links.
