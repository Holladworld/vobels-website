import type { APIRoute } from "astro";
import { createApiPost } from "@/lib/posts-store";

export const POST: APIRoute = async ({ request }) => {
  try {
    const formData = await request.formData();
    const post = await createApiPost({
      title: formData.get("title"),
      content: formData.get("content"),
      author: formData.get("author") || "Admin",
      category: formData.get("category") || "General",
      coverImage: formData.get("coverImage") || "/default-cover.jpg",
    });
    return new Response(JSON.stringify({ success: true, post }), {
      status: 201,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Admin blog creation failed:", error);
    return new Response(JSON.stringify({ success: false, error: "Unable to create the post." }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
};
