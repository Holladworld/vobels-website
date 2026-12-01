import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

type D1DatabaseLike = {
  prepare(query: string): { first<T = unknown>(): Promise<T | null> };
};

export const GET: APIRoute = async () => {
  const db = (env as unknown as { VOBELS_DB?: D1DatabaseLike }).VOBELS_DB;
  const sheetUrl = env.GOOGLE_SHEET_URL;
  const secret = env.VOBELS_ENQUIRY_SECRET;
  const checks: Record<string, boolean> = { database: false, appsScript: false, spreadsheet: false, gmail: false };

  try {
    if (db) {
      await db.prepare("SELECT 1 AS ok").first();
      checks.database = true;
    }
  } catch (error) {
    console.error("D1 integration health check failed:", error);
  }

  if (sheetUrl && secret) {
    try {
      const url = new URL(sheetUrl);
      url.searchParams.set("action", "health");
      url.searchParams.set("token", secret);
      const response = await fetch(url.toString(), { redirect: "follow" });
      const result = await response.json() as {
        success?: boolean;
        spreadsheet?: boolean;
        gmail?: boolean;
      };
      checks.appsScript = response.ok && result.success === true;
      checks.spreadsheet = checks.appsScript && result.spreadsheet === true;
      checks.gmail = checks.appsScript && result.gmail === true;
    } catch (error) {
      console.error("Apps Script integration health check failed:", error);
    }
  }

  const healthy = checks.database && checks.appsScript && checks.spreadsheet && checks.gmail;
  return new Response(JSON.stringify({
    success: healthy,
    checks,
    message: healthy ? "Required backend integrations are responding." : "One or more backend integrations need configuration or authorization.",
  }), {
    status: healthy ? 200 : 503,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
};
