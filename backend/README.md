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

## Cloudflare variables

- `GOOGLE_SHEET_URL` — existing Apps Script URL; retain its current value.
- `VOBELS_ENQUIRY_SECRET` — same secret as the Apps Script property.
- `VOBELS_WHATSAPP_NUMBER` — business WhatsApp number in international digits-only format.
- `VOBELS_ADMIN_SESSION_SECRET` — separate strong secret for admin session signing.

Do not configure `VOBELS_ENQUIRY_WEBHOOK_URL`; the website now reuses `GOOGLE_SHEET_URL`. Keep all secrets out of Git.

## Testing before going live

After the updated Apps Script version and Cloudflare secret are configured, test on the Cloudflare preview:

- Submit one service enquiry, one contact enquiry and one calculator enquiry.
- Submit the free e-book form with consent and verify the marketing subscriber tab.
- Confirm the enquiry and subscriber rows appear in the two new tabs of the existing spreadsheet.
- Confirm WhatsApp follow-up appears after an enquiry is saved.
- Separately test a payment and Flipbook upload/retrieval to verify the original actions still work.

Do not announce the enquiry system as live until these checks pass.
