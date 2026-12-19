import type { APIRoute } from "astro";

// Backward-compatible endpoint: all contact submissions now use the isolated
// Vobels enquiry pipeline instead of the legacy shared Apps Script webhook.
export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json() as Record<string, unknown>;
    const response = await fetch(new URL("/api/enquiries", request.url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "contact",
        service: "General contact",
        name: body.name,
        email: body.email,
        phone: body.phone,
        message: body.message,
        fields: {
          name: body.name,
          email: body.email,
          phone: body.phone,
          message: body.message,
        },
        pageUrl: typeof body.pageUrl === "string" ? body.pageUrl : "",
      }),
    });
    const result = await response.text();
    return new Response(result, {
      status: response.status,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Contact forwarding failed:", error instanceof Error ? error.message : "Unknown error");
    return new Response(JSON.stringify({
      success: false,
      error: "Unable to save your message. Please try again.",
    }), {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
};
