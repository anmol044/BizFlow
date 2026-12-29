# Phase 8 deployment and pilot

## Local verification
Use the existing local backend/.env with APP_ORIGIN=http://localhost:5173 and PORT=4000. From backend run npm ci, npm run generate, npx prisma migrate status, npm run build and npm start. In a second terminal from frontend run npm ci, npm run build and npm exec -- vite preview --host localhost --port 5173 --strictPort. Open http://localhost:5173. Verify /api/v1/ready on localhost port 4000. The preview uses the configured local database. Changes made in the UI persist. Keep Vite preview private.

## Release build
Dockerfile.build exports static UI files and the compiled API with schema, migrations and package manifests. On a Docker host run this from the repository root with a fresh output directory outside the checkout.

    docker build -f Dockerfile.build --target artifacts --output type=local,dest=../bizflow-release .

The output is a build artifact only. The default empty VITE_API_URL assumes a same-origin /api/v1 proxy. To target a separate API origin supply --build-arg VITE_API_URL=https://api.example.com and review cookie and origin policy first. Never put secrets in a Vite variable or build argument. Docker is unavailable on the current workstation. Validate the build on the target before use.

## Hosting decision and release gates
No hosting plan has been selected. Compare [Render free service limits](https://render.com/docs/free) including idle shutdown with [Railway usage pricing](https://railway.com/pricing). Confirm total web, database, storage, backups, network, region and SMTP costs before spending.

1. Confirm the hosting project, public origin, database and budget. Keep staging separate from real customer data.
2. For the existing loopback server use a reverse proxy on the same host. A managed container with external ingress needs a separate listener configuration decision. Serve web/ with SPA fallback for UI routes only. Send /api/v1 to the API. Preserve Origin. Review client IP handling and rate limits before enabling ingress.
3. Install dependencies in api/ with npm ci and npm run generate on the runtime platform before setting NODE_ENV=production. Supply DATABASE_URL, a fresh JWT_SECRET, the exact HTTPS APP_ORIGIN, PORT, SMTP_URL and MAIL_FROM via the host secret store. Validate PostgreSQL TLS and email delivery. Never copy the development .env or seed production.
4. Verify the target database, rehearse restoring a current backup separately and review migrations before running npm run migrate once on the approved target. Run npm start under a process supervisor.
5. Test HTTPS, /api/v1/health, /api/v1/ready, direct SPA paths, sign-in, logout, password recovery, invitations, role boundaries, invoice accuracy, stock and cancellation with synthetic data. Check logs for personal data. Monitor failures, latency and backup success. Keep the previous compatible release available for rollback. Never reset a live database.

## Pilot walkthrough
Use a dedicated test shop with fictional data. Register the owner, then invite one manager and one employee using approved addresses. Never share passwords. Add a product with stock 5, cost ₹7 and price ₹20. Sell one unit for cash without tax or discount. Expect stock 4, net sales ₹20 and gross profit ₹13. Verify the employee cannot access financial reports. Cancel as manager and confirm stock returns to 5. Record browser, device, task, expected and observed behavior and severity. Exclude credentials and customer data. No invitations or feedback requests have been sent.
