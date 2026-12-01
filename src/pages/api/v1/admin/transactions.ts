import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';

export const GET: APIRoute = async () => {
  try {
    const sheetUrl = env.GOOGLE_SHEET_URL;
    const readSecret = env.VOBELS_ENQUIRY_SECRET;

    if (!sheetUrl || !readSecret) {
      throw new Error("Admin data access is not configured");
    }

    const url = new URL(sheetUrl);
    url.searchParams.set("action", "transactions");
    url.searchParams.set("token", readSecret);
    const res = await fetch(url.toString(), { redirect: "follow" });

    if (!res.ok) throw new Error("Spreadsheet service returned an error");

    const data = await res.json();

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: {
        'Content-Type': 'application/json'
      }
    });

  } catch (error: any) {
    console.error('TRANSACTIONS ERROR:', error);

    return new Response(JSON.stringify({
      success: false,
      error: error.message
    }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }
};