# Local only
Use README setup. npm run build produces frontend/dist. For local production preview run npx vite preview. Future hosts must route SPA paths to index.html. Review commercial terms and costs before any deployment.

## Free public pilot
Use the codex/free-pilot release branch based on daea004. The Dockerfile builds both applications and serves them on one origin. Use render.yaml on Render Free with an empty dedicated Neon Free PostgreSQL database. Confirm both workspaces have no paid usage or automatic upgrades enabled. Keep the database URL in Render secret settings only. Use the direct TLS endpoint with full certificate verification for migrations. Do not use the local database from the older version. Their migration histories differ.

The first boot runs prisma migrate deploy, then starts the web process. Render provides RENDER_EXTERNAL_URL, PORT and a generated JWT_SECRET. APP_ORIGIN is only needed for a different canonical HTTPS origin. Keep a single proxy hop only on Render. Verify client IP handling before inviting others. If the database changes, test restoration and schema compatibility before switching releases. Do not reset the live database. No sample account or shared password is seeded. SMTP is optional and email features need separate validation.

Check /api/v1/health and /api/v1/ready over HTTPS. Open /register, create a pilot shop with fictional information, and use Team to add individually assigned staff accounts. Verify tenant isolation and staff permissions. Enter one sample item, make a cash sale, reopen the invoice and test a return, then check stock and close the day. Do not use real customer details or make UPI payments during the pilot. Record the device, task, expected and actual outcome, and severity. Ask pilot participants for consent before collecting feedback. No outreach is authorized by this guide.

## Card-free pilot on Railway
This replaces the Render instructions above for the pilot. Use only a free workspace with no payment method. Connect codex/free-pilot at the repository root, disable automatic deployments and generate a public domain for port 10000. Set PORT to 10000 and APP_ORIGIN to the exact public HTTPS origin with no trailing slash. Set a fresh random JWT_SECRET and the Neon direct DATABASE_URL with sslmode=verify-full in private service variables. Never expose them to the frontend. Leave RENDER unset.

Check outbound PostgreSQL access on the trial. The container runs migrations on startup and Railway checks /api/v1/ready before routing traffic. Verify client IP handling and rate limits on Railway before sharing with participants. Follow the fictional shop walkthrough above. If usage runs out, keep the service paused. Do not upgrade.
