import { defineMiddleware } from "astro:middleware";
import { env } from "cloudflare:workers";
import { verifyAdminSession } from "@/lib/admin-auth";

export const onRequest = defineMiddleware(async (context, next) => {
  const path = context.url.pathname;
  const isAdminPage = path.startsWith("/admin");
  const isAdminApi = path.startsWith("/api/v1/admin/");
  const isLoginPage = path === "/admin/login";
  const isLoginApi = path === "/api/v1/admin/login";
  const isContentMutation = path.startsWith("/api/v1/posts") && context.request.method !== "GET" && context.request.method !== "HEAD";

  if (isLoginPage || isLoginApi) return next();
  if (!isAdminPage && !isAdminApi && !isContentMutation) return next();

  const token = context.cookies.get("admin_session")?.value;
  const valid = await verifyAdminSession(token, env.VOBELS_ADMIN_SESSION_SECRET);

  if (valid) return next();

  if (isAdminApi || isContentMutation) {
    return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  return context.redirect("/admin/login");
});
