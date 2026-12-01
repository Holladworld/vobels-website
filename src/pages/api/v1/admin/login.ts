import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { createAdminSession } from "@/lib/admin-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    const rateDb = (env as unknown as { VOBELS_DB?: any }).VOBELS_DB;
    if (!rateDb) {
      return new Response(JSON.stringify({ ok: false, message: "Admin security storage is not configured." }), {
        status: 503,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    const rate = await enforceRateLimit(rateDb, "admin-login", request.headers.get("cf-connecting-ip") || "unknown", 5, 900);
    if (!rate.allowed) {
      return new Response(JSON.stringify({ ok: false, message: "Too many login attempts. Please wait before trying again." }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": String(rate.retryAfter) },
      });
    }

    const form = await request.formData();

    const email = form.get("email")?.toString();
    const password = form.get("password")?.toString();

    const sessionSecret = env.VOBELS_ADMIN_SESSION_SECRET;
    if (!sessionSecret) {
      return new Response(
        JSON.stringify({ ok: false, message: "Admin authentication is not configured." }),
        {
          status: 503,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
          }
        }
      );
    }

    const isValid =
      Boolean(env.VOBELS_ADMIN_EMAIL && env.VOBELS_ADMIN_PASSWORD) &&
      email === env.VOBELS_ADMIN_EMAIL &&
      password === env.VOBELS_ADMIN_PASSWORD;

    if (!isValid) {
      return new Response(
        JSON.stringify({
          ok: false,
          message: "Invalid credentials"
        }),
        {
          status: 401,
          headers: {
            "Content-Type": "application/json"
          }
        }
      );
    }

    cookies.set("admin_session", await createAdminSession(sessionSecret), {
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      maxAge: 60 * 60 * 24
    });

    return new Response(
      JSON.stringify({
        ok: true
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json"
        }
      }
    );

  } catch (error: any) {
    console.error("LOGIN ERROR:", error);

    return new Response(
      JSON.stringify({
        ok: false,
        error: error.message
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json"
        }
      }
    );
  }
};