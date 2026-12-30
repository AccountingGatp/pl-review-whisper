# GATP Financial Review + QuickBooks connection

Menu 1 is the original offline financial discrepancy review. Menu 2 is now QBO Connection. Menu 3 retrieves the connected company’s Profit and Loss report from QuickBooks Online. It does not post transactions.

## Run locally
1. Install Node.js 22 or newer. Run `npm ci` and create a local .env file for QuickBooks using the five variables below.
2. Add the Intuit Client ID and Client Secret for the selected environment.
3. Generate a random session secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
4. Add `http://localhost:3000/api/qbo` to your Intuit developer app's registered development redirect URIs (use the exact URI you configure).
5. Run `npm start` and open http://localhost:3000. Open QBO Connection, then Connect to QuickBooks. Choose a company and accept the Intuit permission screen.

## Deploy to Vercel
Deploy this folder as a new project (not into the reference repo). Use framework preset Other, root directory at this folder, build command `npm run build`, output directory public. Node.js 22.
Set these five environment variables in Project Settings:
- QBO_CLIENT_ID
- QBO_CLIENT_SECRET
- QBO_ENVIRONMENT (sandbox or production; match the credentials)
- QBO_REDIRECT_URI (e.g. https://YOUR-APP.vercel.app/api/qbo)
- QBO_SESSION_SECRET (random secret, at least 32 characters)

Register the exact HTTPS redirect URI in the Intuit developer app settings and redeploy after setting the variables. Use a stable Vercel production URL or custom domain. Intuit production app approval and applicable redirect/domain requirements must be satisfied before using production credentials. If the app is internal, restrict deployment access to authorized GATP users.

## Behavior and storage
No database. The browser bundle generates Excel and PDF files locally. Intuit OAuth state is verified, tokens are encrypted and authenticated with AES-256-GCM in an HttpOnly, SameSite=Lax cookie (Secure on HTTPS). Tokens never enter JavaScript or HTML. Each browser maintains one company connection; cookie removal/expiry or secret rotation requires reconnecting. Status checks verify CompanyInfo and refresh expired access tokens, and disconnect revokes the refresh token. This is a single-browser, lightweight connection example, not a durable multi-user integration; use server-side token storage with refresh locking before concurrent/production rollout. Never commit .env or expose credentials to frontend code. Opening public/index.html directly still supports Excel review but cannot connect to QBO.

Reference GitHub repository was not modified. It was not accessible for inspection, so this uses the documented standard Intuit OAuth 2.0 flow independently.

## P&L Report
After connecting the intended company, open P&L Report. The default is last calendar year, accrual, monthly columns. Choose dates, method and grouping, then select Generate report. Downloads include collapsed rows. Run `npm test` for mocked OAuth and report API checks. Run `npm run build` after changing reports.js. Startup builds the browser bundle automatically.
