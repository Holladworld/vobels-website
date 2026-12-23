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

export const POST: APIRoute = async ({ request }) => {
  const reference = crypto.randomUUID();
  try {
    if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      return failure("Unsupported submission format. Please use the website form.", "UNSUPPORTED_CONTENT_TYPE", 415, reference);
    }
    const body = await readJsonBodyLimited(request, 5000);
    const rateDb = (env as unknown as { VOBELS_DB?: any }).VOBELS_DB;
    if (!rateDb) {
      console.error("Marketing signup configuration error: VOBELS_DB binding is missing.", reference);
      return failure("The signup service is not connected to its rate-limit database. Please contact Vobels support.", "RATE_LIMIT_DB_BINDING_MISSING", 503, reference);
    }
    let rate: Awaited<ReturnType<typeof enforceRateLimit>>;
    try {
      rate = await enforceRateLimit(rateDb, "marketing-signup", request.headers.get("cf-connecting-ip") || "unknown", 5, 900);
    } catch (error) {
      console.error("Marketing signup rate-limit database query failed:", error instanceof Error ? error.message : "Unknown D1 error", reference);
      return failure("The signup rate-limit database failed. Please share the error code with Vobels support.", "RATE_LIMIT_DATABASE_QUERY_FAILED", 503, reference);
    }
    if (!rate.allowed) {
      return new Response(JSON.stringify({ success: false, error: "Too many signup attempts. Please try again later." }), {
        status: 429,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Retry-After": String(rate.retryAfter) },
      });
    }
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ success: false, error: "Please provide a valid email address." }, 400);
    }

    const webhookUrl = env.GOOGLE_SHEET_URL;
    const secret = env.VOBELS_ENQUIRY_SECRET;
    if (!webhookUrl || !secret) {
      const missing = [!webhookUrl && "GOOGLE_SHEET_URL", !secret && "VOBELS_ENQUIRY_SECRET"].filter(Boolean).join(", ");
      console.error("Marketing signup configuration error: missing " + missing, reference);
      return failure("The Google submission connection is not fully configured. Please contact Vobels support.", !webhookUrl ? "GOOGLE_WEB_APP_URL_MISSING" : "ENQUIRY_SECRET_MISSING", 503, reference);
    }

    if (body.consent !== true) return json({ success: false, error: "Please confirm that you want the requested e-book email." }, 400);

    const allowedBusinessTypes = [
      "Sole proprietorship", "Limited liability company", "Partnership",
      "Startup", "Freelancer / personal brand", "Other",
    ];
    const allowedBusinessStages = [
      "Idea stage", "Just starting", "Operating", "Growing", "Established",
    ];
    const allowedChallenges = [
      "Getting customers and sales", "Business registration and compliance",
      "Branding and digital presence", "Operations and business systems",
      "Funding and cash flow", "Scaling the business", "Other",
    ];
    const optionalChoice = (value: unknown, allowed: string[]) =>
      typeof value === "string" && allowed.includes(value) ? value : "";
    const payload = {
      email,
      name: typeof body.name === "string" ? body.name.trim().slice(0, 160) : "",
      whatsapp: typeof body.whatsapp === "string" ? body.whatsapp.trim().slice(0, 40) : "",
      businessType: optionalChoice(body.businessType, allowedBusinessTypes),
      businessStage: optionalChoice(body.businessStage, allowedBusinessStages),
      biggestChallenge: optionalChoice(body.biggestChallenge, allowedChallenges),
      source: typeof body.source === "string" ? body.source.slice(0, 120) : "website",
      timestamp: typeof body.timestamp === "string" ? body.timestamp.slice(0, 50) : new Date().toISOString(),
      consent: true,
    };

    let response: Response;
    try {
      response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SUBSCRIBE_MARKETING", token: secret, payload }),
        redirect: "follow",
      });
    } catch (error) {
      console.error("Marketing signup could not reach Google Apps Script:", error instanceof Error ? error.message : "Unknown fetch error", reference);
      return failure("Vobels could not connect to the Google submission service. Please retry.", "GOOGLE_WEB_APP_CONNECTION_FAILED", 502, reference);
    }
    if (!response.ok) {
      console.error("Google Apps Script returned HTTP", response.status, reference);
      return failure("Google's submission service returned an HTTP error (" + response.status + "). Please retry.", "GOOGLE_WEB_APP_HTTP_ERROR", 502, reference);
    }

    let result: { success?: boolean; saved?: boolean; emailStatus?: string };
    try {
      result = await response.json() as typeof result;
    } catch {
      console.error("Google Apps Script returned a non-JSON response.", reference);
      return failure("Google's submission service returned an unreadable response. Check the Apps Script deployment.", "GOOGLE_WEB_APP_INVALID_RESPONSE", 502, reference);
    }
    if (result.success !== true || result.saved !== true) {
      console.error("Google Apps Script did not confirm that the marketing subscriber was saved.", reference);
      return failure("Google received the request but did not confirm that your details were saved. Check Apps Script authorization and sheet access.", "GOOGLE_SAVE_NOT_CONFIRMED", 502, reference);
    }
    return json({ success: true, emailStatus: result.emailStatus || "UNKNOWN" });
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return failure("Submission is too large.", "BODY_TOO_LARGE", 413, reference);
    }
    if (error instanceof SyntaxError || (error instanceof Error && error.message === "INVALID_BODY")) {
      return failure("Please submit a valid form.", "INVALID_FORM_BODY", 400, reference);
    }
    console.error("Campaign lead capture failed:", error instanceof Error ? error.message : "Unknown error", reference);
    return failure("The signup service encountered an internal error. Please retry and share the reference with Vobels support.", "SIGNUP_INTERNAL_ERROR", 500, reference);
  }
};
