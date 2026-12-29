# Phase 18 — Option D landing page

## What changed

The root URL now opens the public landing page. The business dashboard moved to `/dashboard`. Sign in opens the existing workspace. Get started opens /dashboard?register=1, which shows the existing account creation form for signed-out visitors. Signed-in users can continue to their existing workspace. Internal dashboard navigation and Express deep links use the new path. Update any bookmarks that previously opened the dashboard at the site root.

The public experience loads independently of the workspace. Both use the existing bundled Manrope font. The public page uses the approved emerald, lime and lavender design, illustrated checkout, floating balances, sticky header, motion controls and responsive layouts. The language selector covers this page in English, Hindi and Gujarati. It does not translate the authenticated application.

## Try the sample shop

1. Increase tea from one to two packets. The sample bill changes from ₹209 to ₹329. Choose Cash, UPI or Udhaar and record the sale.
2. Follow See impact to review sales, estimated profit, stock, outstanding credit and payment balances. Five or fewer remaining units trigger the low-stock message.
3. Try the ₹50 cash expense and the latest-bill return. Close the sample day to stop new entries. Reset or start a new day to restore the example values.
4. Scroll through the four stages of the illustrative shopkeeper journey. The phone illustration is independent of checkout. Adjust the three sliders to estimate monthly hours saved.

## Data boundaries and assumptions

The simulation is a local React reducer with no persistence or financial API writes. A fresh load resets it. Sales include the ₹850 example already received by UPI. Opening cash is ₹1,250. Initial sample costs are ₹640. Profit deducts product costs and expenses, excluding taxes and fees. Returns restore inventory and reverse the latest simulated sale. The demo does not implement the real POS, accounting or drawer close rules. Time estimates use bills per day × assumed seconds saved per bill × workdays per month ÷ 3,600. They are illustrative.

## Implementation

- frontend/src/main.tsx and WorkspaceRoot.tsx separate public and business entry points.
- frontend/src/landing contains strict TypeScript demo state, UI, CSS and unit tests.
- frontend/src/App.tsx and inventory/Workspace.tsx link to the existing dashboard and account forms.
- backend/src/web.ts serves the dashboard deep link. backend/verify.mjs exercises the landing page and existing workflows on a disposable database.

No new packages, database migrations, paid services or changes to authentication permissions. Deployment remains paused.

## Limitations

The translated copy has not been independently reviewed by native speakers. Browser checks use desktop Chromium engines with simulated viewports. Physical devices, Firefox, WebKit, screen-reader testing and public hosting remain unverified. The existing PostgreSQL client deprecation warning remains. Phase 18 did not reassess previous dependency findings or reconcile the inventory differences reported in Phase 16.

## Verification

Both lint, type checks and production builds passed. 58 frontend, 19 backend unit and 12 isolated PostgreSQL tests passed. Chrome and Edge exercised the demo, verified zero API requests before sign-in, switched all three languages at 320, 375, 768, 1024 and 1440 px, and checked sign-in, registration and the existing business workflows. Disposable restore verified 28 tables and constraints.

The initial concurrent run hit a five-second tenant test timeout. Limiting the integration suite to three workers kept the original assertions and timeout. A combined browser and load run also hit HTTP 429 on loopback. The harness now waits for a new rate-limit window when its remaining budget is too small for the load checks. No production limit changed. Final runs passed.

[Desktop screenshot](phase-18-evidence/chrome-landing-1440.png) · [Mobile screenshot](phase-18-evidence/chrome-landing-375.png)
