import type { APIRoute } from "astro";

// The old public ping endpoint exposed raw Apps Script responses. The
// authenticated admin integration health endpoint replaces that diagnostic.
export const GET: APIRoute = async () => new Response(null, { status: 404 });
