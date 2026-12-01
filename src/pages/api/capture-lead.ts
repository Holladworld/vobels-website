import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { enforceRateLimit, readJsonBodyLimited } from "@/lib/rate-limit";

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

export const POST: APIRoute = async ({ request }) => {
  try {
    if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      return json({ success: false, error: "Unsupported submission format." }, 415);
    }
    const body = await readJsonBodyLimited(request, 5000);
    const rateDb = (env as unknown as { VOBELS_DB?: any }).VOBELS_DB;
    if (!rateDb) return json({ success: false, error: "Our signup service is temporarily unavailable." }, 503);
    const rate = await enforceRateLimit(rateDb, "marketing-signup", request.headers.get("cf-connecting-ip") || "unknown", 5, 900);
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
      return json({ success: false, error: "Our enquiry service is temporarily unavailable." }, 503);
    }

    if (body.consent !== true) return json({ success: false, error: "Please confirm that you want the requested e-book email." }, 400);

    const payload = {
      email,
      name: typeof body.name === "string" ? body.name.slice(0, 160) : "",
      source: typeof body.source === "string" ? body.source.slice(0, 120) : "website",
      consent: true,
    };

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SUBSCRIBE_MARKETING", token: secret, payload }),
      redirect: "follow",
    });
    if (!response.ok) return json({ success: false, error: "We couldn't save your details. Please try again." }, 502);

    const result = await response.json() as { success?: boolean; saved?: boolean; emailStatus?: string };
    if (result.success !== true || result.saved !== true) {
      return json({ success: false, error: "We couldn't confirm that your details were saved." }, 502);
    }
    return json({ success: true, emailStatus: result.emailStatus || "UNKNOWN" });
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return json({ success: false, error: "Submission is too large." }, 413);
    }
    if (error instanceof SyntaxError || (error instanceof Error && error.message === "INVALID_BODY")) {
      return json({ success: false, error: "Please submit a valid form." }, 400);
    }
    console.error("Campaign lead capture failed:", error instanceof Error ? error.message : "Unknown error");
    return json({ success: false, error: "Unable to save your details. Please try again." }, 500);
  }
};
