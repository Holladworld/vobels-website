import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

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
    const body = await request.json() as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      return json({ success: false, error: "Please provide a valid email address." }, 400);
    }

    const webhookUrl = env.VOBELS_ENQUIRY_WEBHOOK_URL;
    const secret = env.VOBELS_ENQUIRY_SECRET;
    if (!webhookUrl || !secret) {
      return json({ success: false, error: "Our enquiry service is temporarily unavailable." }, 503);
    }

    const payload = {
      kind: "campaign",
      service: "Website lead capture",
      name: "Website lead",
      email,
      phone: "",
      message: "",
      fields: {
        businessType: typeof body.businessType === "string" ? body.businessType.slice(0, 120) : "",
        shareCapital: typeof body.shareCapital === "string" || typeof body.shareCapital === "number" ? String(body.shareCapital).slice(0, 80) : "",
        source: typeof body.source === "string" ? body.source.slice(0, 120) : "website",
      },
      pageUrl: typeof body.pageUrl === "string" ? body.pageUrl.slice(0, 1000) : "",
      submittedAt: new Date().toISOString(),
    };

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CREATE_ENQUIRY", token: secret, payload }),
      redirect: "follow",
    });
    if (!response.ok) return json({ success: false, error: "We couldn't save your details. Please try again." }, 502);

    const result = await response.json() as { success?: boolean; saved?: boolean };
    if (result.success !== true || result.saved !== true) {
      return json({ success: false, error: "We couldn't confirm that your details were saved." }, 502);
    }
    return json({ success: true });
  } catch (error) {
    console.error("Campaign lead capture failed:", error instanceof Error ? error.message : "Unknown error");
    return json({ success: false, error: "Unable to save your details. Please try again." }, 500);
  }
};
