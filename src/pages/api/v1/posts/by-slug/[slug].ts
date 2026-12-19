import type { APIRoute } from "astro";
import { getPostBySlug } from "@/lib/posts-store";

export const GET: APIRoute = async ({ params }) => {
  try {
    const post = await getPostBySlug(params.slug || "");
    if (!post || post.draft) {
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ post }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Blog slug lookup failed:", error);
    return new Response(JSON.stringify({ error: "Blog storage is temporarily unavailable." }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
};
