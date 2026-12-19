# Vobels website backend — existing Apps Script

The website will use the **existing Vobels Apps Script web app** and its existing `Vobels_Master_Finance` spreadsheet. Do not create another Apps Script project or another spreadsheet for enquiries.

## What is being added

The original Apps Script actions for payments, transactions, contact handling and Flipbook remain in place. Two new actions are added:

- `CREATE_ENQUIRY`: saves service, contact and calculator enquiries to an `Enquiries` tab.
- `SUBSCRIBE_MARKETING`: saves only people who explicitly request the free e-book to a `Marketing_Subscribers` tab.

Both tabs are created inside the existing `Vobels_Master_Finance` spreadsheet by reusing the original spreadsheet helper. Existing payment tabs and Flipbook operations continue using the same spreadsheet.

## What needs to be done once the branch is approved for deployment

1. Open the **existing** Vobels Apps Script project.
2. In Project Settings → Script Properties, add `VOBELS_ENQUIRY_SECRET` with a long random secret. The same value must be added as a Cloudflare Worker secret. Do not put it in website source code.
3. Replace the existing Apps Script project's `Code.gs` with the integrated `backend/apps-script/Code.gs` from this branch. This file contains the original code plus the new actions.
4. Save, then choose Deploy → Manage deployments → Edit on the **existing** web-app deployment. Select New version and deploy. Keep the existing deployment; do not create a second one. The existing /exec URL should remain the endpoint.
5. Keep the existing `GOOGLE_SHEET_URL` Cloudflare variable pointing to that same /exec URL.

Optional Script Property:
- `VOBELS_ENQUIRY_NOTIFY_EMAIL` — inbox for enquiry notifications. If omitted, the existing Vobels contact inbox is used.

## Persistent blog storage and shared rate limiting

Dynamic posts created in the admin are stored in Cloudflare D1, not the Worker filesystem or process memory. The same D1 database stores shared rate-limit counters for admin login and public enquiries.

1. In Cloudflare, create a D1 database named `vobels-website-data`.
2. Apply `migrations/0001_blog_and_rate_limits.sql` to that database (Cloudflare D1 → database → Console, or `npx wrangler d1 execute vobels-website-data --remote --file=migrations/0001_blog_and_rate_limits.sql`).
3. Bind the database to the production Worker as `VOBELS_DB`. The binding name is case-sensitive.
4. Add the same D1 binding to the preview/staging Worker before testing there.
5. Add the database binding to `wrangler.toml` using the database ID Cloudflare gives you. Do not use a placeholder ID in a deployment.

The D1 database is a prerequisite for admin login, dynamic blog publishing, and enquiry submissions. Existing Markdown/MDX blog articles remain in the repository and are combined with D1 posts. New posts survive Worker restarts and deployments.

Rate limits currently use a shared fixed window keyed by a SHA-256 hash of the Cloudflare client IP; raw IP addresses are not stored:
- Admin login: 5 attempts per 15 minutes.
- Public enquiries: 8 submissions per 15 minutes.
- E-book/marketing signups: 5 submissions per 15 minutes.
- Oversized enquiry JSON is rejected while streaming, including when Content-Length is absent; marketing signup JSON is capped at 5 KB.

## Cloudflare variables

- `GOOGLE_SHEET_URL` — existing Apps Script URL; retain its current value.
- `VOBELS_ENQUIRY_SECRET` — same secret as the Apps Script property.
- `VOBELS_WHATSAPP_NUMBER` — business WhatsApp number in international digits-only format.
- `VOBELS_ADMIN_EMAIL` — admin login email.
- `VOBELS_ADMIN_PASSWORD` — strong admin login password.
- `VOBELS_ADMIN_SESSION_SECRET` — separate strong secret for admin session signing.
- `PAYSTACK_SECRET_KEY` — existing Paystack secret; retain the current value.
- D1 binding `VOBELS_DB` — persistent blog and rate-limit database.

Do not configure `VOBELS_ENQUIRY_WEBHOOK_URL`; the website now reuses `GOOGLE_SHEET_URL`. Keep all secrets out of Git.

### Preview environment

Cloudflare Preview deployments have their own variables and secrets. Before testing the admin login on a branch preview, configure `VOBELS_ADMIN_EMAIL`, `VOBELS_ADMIN_PASSWORD`, and `VOBELS_ADMIN_SESSION_SECRET` in the Preview environment, along with the other required secrets and the `VOBELS_DB` binding. Use the intended admin credentials for that environment. After changing Preview secrets or bindings, trigger a fresh deployment of the branch so the deployed Worker receives the updated configuration. Keep Production settings separate; this preview setup does not require changing or deploying `main`.

## Integration health check

After the Apps Script deployment, D1 binding and Cloudflare secrets are configured, sign in to the admin and request `GET /api/v1/admin/integrations`. The endpoint is protected by the admin session and reports only boolean health results for D1, Apps Script, the existing spreadsheet and Gmail authorization. It does not reveal secrets or customer records.

A healthy response is required before the enquiry or admin features are considered live. This check verifies connectivity and authorization; it does not replace the form, payment or Flipbook regression tests below.

## Testing before going live

After the updated Apps Script version and Cloudflare secret are configured, test on the Cloudflare preview:

- Submit one service enquiry, one contact enquiry and one calculator enquiry.
- Submit the free e-book form with consent and verify the marketing subscriber tab.
- Confirm the enquiry and subscriber rows appear in the two new tabs of the existing spreadsheet.
- Confirm WhatsApp follow-up appears after an enquiry is saved.
- Separately test a payment and Flipbook upload/retrieval to verify the original actions still work.

Do not announce the enquiry system as live until these checks pass.
