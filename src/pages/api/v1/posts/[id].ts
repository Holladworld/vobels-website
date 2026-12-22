import type { APIRoute } from "astro";
import { deleteApiPost, getPostById, updateApiPost } from "@/lib/posts-store";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

export const GET: APIRoute = async ({ params }) => {
  try {
    const post = await getPostById(params.id || "");
    return post && !post.draft ? json({ post }) : json({ error: "Not found" }, 404);
  } catch (error) {
    console.error("Blog post lookup failed:", error);
    return json({ error: "Blog storage is temporarily unavailable." }, 503);
  }
};

export const PUT: APIRoute = async ({ params, request }) => {
  try {
    const body = await request.json() as Record<string, unknown>;
    const post = await updateApiPost(params.id || "", body);
    return post ? json({ success: true, post }) : json({ error: "Not found or cannot edit" }, 404);
  } catch (error) {
    console.error("Blog post update failed:", error);
    return json({ error: "Blog storage is temporarily unavailable." }, 503);
  }
};

export const DELETE: APIRoute = async ({ params }) => {
  try {
    const existing = await getPostById(params.id || "");
    if (!existing) return json({ error: "Not found or cannot delete" }, 404);
    await deleteApiPost(params.id || "");
    return json({ success: true });
  } catch (error) {
    console.error("Blog post deletion failed:", error);
    return json({ error: "Blog storage is temporarily unavailable." }, 503);
  }
};
