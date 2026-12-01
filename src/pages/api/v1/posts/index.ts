import type { APIRoute } from "astro";
import { createApiPost, getAllPosts } from "@/lib/posts-store";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

export const GET: APIRoute = async () => {
  try {
    const posts = await getAllPosts();
    return json({ posts: posts.filter((post) => !post.draft) });
  } catch (error) {
    console.error("Blog list failed:", error);
    return json({ error: "Blog storage is temporarily unavailable." }, 503);
  }
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json() as Record<string, unknown>;
    const post = await createApiPost(body);
    return json({ success: true, post }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create post.";
    const status = message.includes("required") || message.includes("slug") ? 400 : 503;
    console.error("Blog post creation failed:", message);
    return json({ success: false, error: status === 400 ? message : "Blog storage is temporarily unavailable." }, status);
  }
};
