# PocketLedger

[Open the live app](https://pocketledger.shivamkr2312.workers.dev/) · [Run locally](#run-locally) · [How it works](#how-it-works) · [Tests](#tests)

PocketLedger is a mobile-first expense tracker for everyday spending and shared bills. Try it in guest mode, or sign in with a verified email and password or Google to keep a private ledger across devices.

## Why I built it

When I pay for a group dinner, the amount that leaves my account is different from what I spent on myself. A single expense entry hides that difference. PocketLedger keeps both numbers visible and tracks repayments separately.

For example, imagine paying Rs 900 for dinner with two friends. Split it equally and your share is Rs 300. The other Rs 600 is outstanding. If one friend pays back Rs 200, you can record that partial repayment and see the remaining Rs 400 without changing your share of the meal.

## Try it in a minute

1. Open **Quick Expense**, choose a category and enter an amount. The date defaults to today.
2. In **Split Expenses**, add two fictional members and split a bill equally or specify each share. Record a partial repayment and check the member balance.
3. Set a monthly category budget and return to **Overview** to see how spending compares with your plan.

Use a fresh browser profile for sample entries. Guest records stay in that browser, and clearing site storage removes them.

## What it does

| Area | Details |
| --- | --- |
| Everyday tracking | Add, edit, search and filter income and expenses. Choose from 30 built-in categories or create your own. |
| Planning | Review monthly totals, category breakdowns and six-month trends. Track savings goals and see in-app budget warnings at 80% and 100%. |
| Shared expenses | Reuse members, track equal or custom shares, inspect bill history and record partial or full repayments. An optional phone number opens a WhatsApp draft for you to review and send. |
| Import and export | Import transactions from CSV, review possible duplicates, or paste a UPI receipt for local parsing and category suggestions. Export transactions to CSV. |
| Account access | Register with email, verify by link, reset a password or sign in with Google. Signed-in users can explicitly link their own Google account in Settings. |

## How it works

The interface uses HTML, CSS and vanilla JavaScript. A Node build script embeds the three browser assets in a Cloudflare Worker, so the page and API share one origin.

```text
Browser
  |-- Guest edits ----------------------> localStorage
  |-- Account sign-in ------------------> Firebase Authentication
  |-- HTTPS requests with ID token -----> Cloudflare Worker
                                              |-- Google signing keys and account check
                                              |-- Cloudflare D1, scoped by Firebase UID
```

- **Guest and account data stay separate.** A user can confirm a one-time copy into a never-saved account. The guest copy remains on that browser. Linking sign-in methods does not merge two existing ledgers.
- **Passwords go directly to Firebase.** Firebase manages tab-scoped session persistence. On refresh the app requests a fresh ID token and waits for the Worker to verify the session before rendering the account ledger.
- **The Worker checks identity on the server.** It verifies the signature, issuer, audience, token times, supported provider and verified email, then checks the Firebase account. The project and UID determine the storage key.
- **A ledger is a versioned JSON document.** A stale write receives HTTP 409 so another device's newer changes are preserved. Amounts use integer minor units, such as paise for INR. There is no automatic currency conversion.

## Run locally

Use Node.js **22.13 or newer** with npm. The guest preview uses built-in Node modules, including SQLite, with no package installation or cloud account required.

```sh
git clone https://github.com/shivamkr2312/PocketLedger.git
cd PocketLedger
npm run build
npm run dev
```

Open [http://localhost:5173/](http://localhost:5173/). Rebuild and restart the server after changing the UI or Worker. Guest storage belongs to the browser origin, so switching ports gives you a separate guest ledger.

### Optional Firebase sign-in

1. Register a web app in your own Firebase project. Enable Email/Password and Google in Authentication. Select a support email for Google and keep one account per email.
2. Add `localhost` and your own deployed hostname to Authentication's authorized domains. Keep the default Firebase verification and reset link handlers.
3. Create `data/firebase-local.json` with the four **public web app** fields below. The directory is ignored by Git. Never use a service account key or OAuth client secret here.

```json
{
  "apiKey": "YOUR_WEB_API_KEY",
  "authDomain": "YOUR_PROJECT.firebaseapp.com",
  "projectId": "YOUR_PROJECT",
  "appId": "YOUR_WEB_APP_ID"
}
```

Run `npm run dev -- --firebase` and use **localhost**. Authentication and email actions use the real Firebase project. The local account database defaults to memory and resets when the server stops. For local persistence, set `LOCAL_DB` to a SQLite file under an existing ignored `data/` directory. Use fictional transactions when testing.

### Deploy your own Worker

Copy `wrangler.example.jsonc` to `wrangler.jsonc`. Replace the example names and database ID with your own Worker and D1 details. Keep the binding named `DB`. Review the SQL under `drizzle/` and verify your target account before applying migrations.

```sh
npx wrangler login
npx wrangler d1 migrations apply DB --remote
npm run build
npx wrangler deploy --keep-vars
```

To activate sign-in on your own deployment, run `npx wrangler secret put FIREBASE_WEB_CONFIG` and paste the four-field JSON as a single line at the prompt. This keeps deployment configuration out of source control. The app intentionally serves those public fields to the Firebase browser SDK. The Worker must be able to reach Google signing keys and the Identity Toolkit account lookup API.

## Tests

```sh
npm test
npm run build
npm run validate
```

The release check passed all seven Node tests. They cover anonymous access, isolation between users, stale writes, money validation, device token handling, split bills, signed Firebase test tokens and rejection of obsolete OTP routes. Validation checks the generated Worker's module export.

On Windows with Microsoft Edge installed, run `node tests/session.browser.mjs` after the build. This separate browser check uses a temporary profile, simulated Firebase responses and an in-memory database. It covers registration, failed verification requests, retry, password reset, Google popup errors, session restoration and sign-out. Real email delivery and provider consent require a separate manual check.

## Repository guide

| Path | Purpose |
| --- | --- |
| `ui/` | Layout, responsive styling, forms, ledger views and Firebase browser integration |
| `worker/index.js` | Asset delivery, authentication, data validation and D1 operations |
| `drizzle/` | SQL migration for ledgers and scoped device tokens |
| `scripts/` | Bundling, local server, SQLite adapter and artifact validation |
| `tests/` | API, authentication and isolated browser regression tests |

## Limits and next steps

PocketLedger does not connect to banks, initiate payments or send WhatsApp messages automatically. UPI import requires manually pasting receipt text. Never paste an OTP, PIN or sensitive account details. CSV export covers transactions, not the entire ledger.

The next step I want to explore is an opt-in Android companion that turns payment notifications into entries for review. The Worker has a tested device-ingestion API, but the Android client and automatic tracking are still planned.

## Project note

I developed PocketLedger as a hands-on portfolio project, shaping its features and user experience, configuring Firebase and Cloudflare, and testing the application before release. I used AI tools to assist with implementation and debugging.
