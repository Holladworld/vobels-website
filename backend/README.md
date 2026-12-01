# Vobels enquiry backend setup

This is a separate Google Apps Script web app for Vobels website enquiries. **Do not replace the existing shared Vobels Apps Script deployment**: that deployment also handles payment and Flipbook operations.

## 1. Create a separate Google Apps Script project

1. Create a new standalone Apps Script project.
2. Copy the contents of `enquiry-webhook.gs` into its `Code.gs` file.
3. Create a Google spreadsheet for enquiry records and copy its spreadsheet ID.
4. In Apps Script **Project Settings → Script Properties**, add:

| Property | Value |
| --- | --- |
| `VOBELS_ENQUIRY_SECRET` | A long, randomly generated secret |
| `VOBELS_ENQUIRY_SPREADSHEET_ID` | The new spreadsheet ID |
| `VOBELS_ENQUIRY_NOTIFY_EMAIL` | The Vobels inbox for enquiry notifications |

5. Deploy as a **Web app**, executing as the deploying account, with access set to **Anyone**. The endpoint validates the shared secret in the POST body; do not publish that secret in website code.
6. Copy the deployed `/exec` URL.

The script creates two separate tabs on first use:
- `Enquiries` — service, contact, calculator and campaign submissions.
- `Marketing_Subscribers` — reserved for explicit marketing opt-ins; ordinary enquiries are never automatically subscribed.

The enquiry row is written before email notification is attempted. The response confirms whether the row was saved independently of whether the notification email succeeded.

## 2. Configure Cloudflare

Set these variables/secrets for the Vobels website Worker, for both the production and preview environments as appropriate:

- `VOBELS_ENQUIRY_WEBHOOK_URL` — the new Apps Script web-app URL.
- `VOBELS_ENQUIRY_SECRET` — exactly the same secret as the Apps Script property.
- `VOBELS_ADMIN_SESSION_SECRET` — a separate, strong random secret used to sign admin sessions.
- `VOBELS_WHATSAPP_NUMBER` — the Vobels business WhatsApp number in international format, digits only (country code followed by the number; no `+`, spaces or punctuation). It is read server-side and used to build the post-save WhatsApp link.

Do not reuse the Apps Script secret as the admin session secret. Keep all three values out of Git.

The admin login now requires `VOBELS_ADMIN_SESSION_SECRET`; without it, login fails closed rather than issuing the old predictable cookie.

## 3. Test before switching traffic

Use the Cloudflare branch preview and submit:
- each of the seven service forms;
- the general contact form;
- the calculator follow-up;
- the campaign lead capture.

Confirm that each submission creates exactly one row in `Enquiries`. Confirm that notification status is recorded separately. Also verify that invalid email, missing contact details and the honeypot behave as expected. After a successful save, confirm that the WhatsApp link opens with the service name and enquiry reference prefilled. If `VOBELS_WHATSAPP_NUMBER` is not configured, the enquiry must still save and the page must show the normal follow-up confirmation.

Do not announce the enquiry backend as live until the Apps Script web app is deployed, Cloudflare variables are configured, and real preview submissions are confirmed in the spreadsheet.
