# GATP Financial Review + QuickBooks connection

P&L Report retrieves the connected company’s Profit and Loss report. Financial Review analyzes reports and can save a Gmail draft. QBO Connection manages QuickBooks and Gmail separately.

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

## Optional Gmail drafts

1. Enable the Gmail API in Google Cloud. Configure Google Auth Platform branding, audience and data access for email and https://www.googleapis.com/auth/gmail.compose. Add test users if the app is in external testing. Public use of this restricted scope may require Google verification.
2. Create a Web application OAuth client. Add `https://pl-review-whisper.vercel.app` as an authorized JavaScript origin and add `http://localhost:3000` for local development. Use exact origins without paths. This popup flow needs no redirect URI.
3. Set `GOOGLE_CLIENT_ID` to the public web client ID in Vercel Production and redeploy. Use the same variable in .env locally. No client secret is needed. Keep the existing QuickBooks configuration unchanged.
4. Choose QBO Connection → Connect Gmail. In Financial Review choose Send Email as Draft, enter one recipient, a subject and a plain-text body, then select Save to Gmail Drafts. Check Drafts in the displayed account.

Google's compose permission also authorizes sending. The app uses only drafts.create and does not attach financial reports. The browser holds a short-lived token in memory and calls Google directly. Reconnect after expiration or reloading. Disconnect requests revocation of this app's Google grant.
