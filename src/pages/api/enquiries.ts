import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { enforceRateLimit, readJsonBodyLimited } from "@/lib/rate-limit";

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const failure = (error: string, errorCode: string, status: number, reference: string) =>
  json({ success: false, error, errorCode, reference }, status);

const clean = (value: unknown, max = 2000): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const POST: APIRoute = async ({ request, url }) => {
  const reference = crypto.randomUUID();
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return failure("Unsupported submission format. Please use the website form.", "UNSUPPORTED_CONTENT_TYPE", 415, reference);
  }
  try {
    const incoming = await readJsonBodyLimited(request, 30000);
    const kind = clean(incoming.kind, 40);
    const fields = incoming.fields && typeof incoming.fields === "object" && !Array.isArray(incoming.fields)
      ? incoming.fields as Record<string, unknown>
      : {};

    // Quietly accept honeypot submissions without forwarding them to the data store.
    if (clean(fields.website, 200)) return json({ success: true });

    const rateDb = (env as unknown as { VOBELS_DB?: any }).VOBELS_DB;
    if (!rateDb) {
      console.error("Enquiry configuration error: VOBELS_DB binding is missing.", reference);
      return failure("The enquiry service is not connected to its rate-limit database. Please contact Vobels support.", "RATE_LIMIT_DB_BINDING_MISSING", 503, reference);
    }
    let rate: Awaited<ReturnType<typeof enforceRateLimit>>;
    try {
      rate = await enforceRateLimit(rateDb, "enquiry", request.headers.get("cf-connecting-ip") || "unknown", 8, 900);
    } catch (error) {
      console.error("Enquiry rate-limit database query failed:", error instanceof Error ? error.message : "Unknown D1 error", reference);
      return failure("The enquiry rate-limit database failed. Please share the error code with Vobels support.", "RATE_LIMIT_DATABASE_QUERY_FAILED", 503, reference);
    }
    if (!rate.allowed) {
      return new Response(JSON.stringify({ success: false, error: "Too many submissions. Please try again later." }), {
        status: 429,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Retry-After": String(rate.retryAfter) },
      });
    }

    const allowedKinds = ["service", "contact", "calculator", "campaign"];
    if (!allowedKinds.includes(kind)) return json({ success: false, error: "Invalid enquiry type." }, 400);

    const name = clean(incoming.name || fields.name || fields.client_name || fields.full_name, 160);
    const email = clean(incoming.email || fields.email, 254).toLowerCase();
    const phone = clean(incoming.phone || fields.phone || fields.whatsapp || fields.contact, 80);
    const message = clean(incoming.message || fields.message, 5000);

    if (name.length < 2) return json({ success: false, error: "Please enter your name." }, 400);
    if (!email && !phone) return json({ success: false, error: "Please provide an email address or phone number." }, 400);
    if (email && !validEmail(email)) return json({ success: false, error: "Please enter a valid email address." }, 400);

    const service = clean(incoming.service, 100);
    const safeFields: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields).slice(0, 60)) {
      if (key === "website") continue;
      const safeKey = clean(key, 80);
      if (!safeKey) continue;
      safeFields[safeKey] = typeof value === "string" ? clean(value, 3000) : JSON.stringify(value).slice(0, 5000);
    }

    const webhookUrl = env.GOOGLE_SHEET_URL;
    const secret = env.VOBELS_ENQUIRY_SECRET;
    if (!webhookUrl || !secret) {
      const missing = [!webhookUrl && "GOOGLE_SHEET_URL", !secret && "VOBELS_ENQUIRY_SECRET"].filter(Boolean).join(", ");
      console.error("Vobels enquiry backend is not configured; missing " + missing, reference);
      return failure("The Google submission connection is not fully configured. Please contact Vobels support.", !webhookUrl ? "GOOGLE_WEB_APP_URL_MISSING" : "ENQUIRY_SECRET_MISSING", 503, reference);
    }

    const payload = {
      kind,
      service,
      name,
      email,
      phone,
      message,
      fields: safeFields,
      pageUrl: clean(incoming.pageUrl, 1000) || url.pathname,
      referrer: clean(incoming.referrer, 1000),
      submittedAt: new Date().toISOString(),
      userAgent: clean(request.headers.get("user-agent"), 300),
    };

    let upstream: Response;
    try {
      upstream = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CREATE_ENQUIRY", token: secret, payload }),
        redirect: "follow",
      });
    } catch (error) {
      console.error("Enquiry could not reach Google Apps Script:", error instanceof Error ? error.message : "Unknown fetch error", reference);
      return failure("Vobels could not connect to the Google submission service. Please retry.", "GOOGLE_WEB_APP_CONNECTION_FAILED", 502, reference);
    }

    if (!upstream.ok) {
      console.error("Google Apps Script returned HTTP", upstream.status, reference);
      return failure("Google's submission service returned an HTTP error (" + upstream.status + "). Please retry.", "GOOGLE_WEB_APP_HTTP_ERROR", 502, reference);
    }

    let result: { success?: boolean; saved?: boolean; recordId?: string };
    try {
      result = await upstream.json() as typeof result;
    } catch {
      console.error("Google Apps Script returned a non-JSON enquiry response.", reference);
      return failure("Google's submission service returned an unreadable response. Check the Apps Script deployment.", "GOOGLE_WEB_APP_INVALID_RESPONSE", 502, reference);
    }
    if (result.success !== true || result.saved !== true) {
      console.error("Google Apps Script did not confirm that the enquiry was saved.", reference);
      return failure("Google received the enquiry but did not confirm that it was saved. Check Apps Script authorization and sheet access.", "GOOGLE_SAVE_NOT_CONFIRMED", 502, reference);
    }

    const whatsappNumber = (env.VOBELS_WHATSAPP_NUMBER || "").replace(/\D/g, "");
    const recordId = typeof result.recordId === "string" ? result.recordId : "";
    const whatsappMessage = [
      "Hello Vobels, I have submitted an enquiry through your website.",
      "Service: " + service,
      "Enquiry reference: " + recordId,
      "Please assist me with the next steps."
    ].join("\n");
    const whatsappUrl = whatsappNumber
      ? "https://wa.me/" + whatsappNumber + "?text=" + encodeURIComponent(whatsappMessage)
      : undefined;

    return json({ success: true, recordId, whatsappUrl });
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return failure("Submission is too large.", "BODY_TOO_LARGE", 413, reference);
    }
    if (error instanceof SyntaxError || (error instanceof Error && error.message === "INVALID_BODY")) {
      return failure("Please submit a valid form.", "INVALID_FORM_BODY", 400, reference);
    }
    console.error("Vobels enquiry submission failed:", error instanceof Error ? error.message : "Unknown error", reference);
    return failure("The enquiry service encountered an internal error. Please retry and share the reference with Vobels support.", "ENQUIRY_INTERNAL_ERROR", 500, reference);
  }
};
