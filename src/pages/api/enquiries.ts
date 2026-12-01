import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { enforceRateLimit, readJsonBodyLimited } from "@/lib/rate-limit";

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const clean = (value: unknown, max = 2000): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const POST: APIRoute = async ({ request, url }) => {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return json({ success: false, error: "Unsupported submission format." }, 415);
  }
  try {
    const incoming = await readJsonBodyLimited(request, 30000);
    const kind = clean(incoming.kind, 40);
    const fields = incoming.fields && typeof incoming.fields === "object" && !Array.isArray(incoming.fields)
      ? incoming.fields as Record<string, unknown>
      : {};

    // Quietly accept honeypot submissions without forwarding them to the data store.
    if (clean(fields.website, 200)) return json({ success: true });

    const rateDb = (env as unknown as { VOBELS_DB?: Parameters<typeof enforceRateLimit>[0] }).VOBELS_DB;
    if (!rateDb) return json({ success: false, error: "Our enquiry service is temporarily unavailable." }, 503);
    const rate = await enforceRateLimit(rateDb, "enquiry", request.headers.get("cf-connecting-ip") || "unknown", 8, 900);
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
      console.error("Vobels enquiry backend is not configured.");
      return json({ success: false, error: "Our enquiry service is temporarily unavailable. Please try again shortly." }, 503);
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

    const upstream = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CREATE_ENQUIRY", token: secret, payload }),
      redirect: "follow",
    });

    if (!upstream.ok) {
      console.error("Vobels enquiry backend returned HTTP", upstream.status);
      return json({ success: false, error: "We couldn't save your enquiry. Please try again." }, 502);
    }

    const result = await upstream.json() as { success?: boolean; saved?: boolean; recordId?: string };
    if (result.success !== true || result.saved !== true) {
      console.error("Vobels enquiry backend did not confirm a saved record.");
      return json({ success: false, error: "We couldn't confirm that your enquiry was saved. Please try again." }, 502);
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
      return json({ success: false, error: "Submission is too large." }, 413);
    }
    if (error instanceof SyntaxError || (error instanceof Error && error.message === "INVALID_BODY")) {
      return json({ success: false, error: "Please submit a valid form." }, 400);
    }
    console.error("Vobels enquiry submission failed:", error instanceof Error ? error.message : "Unknown error");
    return json({ success: false, error: "Something went wrong while sending your enquiry. Please try again." }, 500);
  }
};
