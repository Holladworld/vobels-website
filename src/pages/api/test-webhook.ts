import type { APIRoute } from "astro";

// The former test route called a live shared Apps Script deployment with
// malformed transaction data. Keep the path inert until a private test
// mechanism is designed; never expose a public webhook test endpoint.
export const GET: APIRoute = async () =>
  new Response(JSON.stringify({ success: false, error: "Not found" }), {
    status: 404,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
