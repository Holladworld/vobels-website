import { getCollection } from "astro:content";
import { env } from "cloudflare:workers";

type StoredPost = {
  id: string;
  title: string;
  slug: string;
  content: string;
  author: string;
  category: string;
  coverImage: string;
  publishDate: string;
  snippet: string;
  tags: string[];
  draft: boolean;
  source: "api";
};

type D1Result<T> = { results: T[]; success: boolean };
type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<D1Result<T>>;
  run(): Promise<unknown>;
};
type D1DatabaseLike = { prepare(query: string): D1Statement };

function database(): D1DatabaseLike {
  const db = (env as unknown as { VOBELS_DB?: D1DatabaseLike }).VOBELS_DB;
  if (!db) throw new Error("Blog storage is not configured. Bind the VOBELS_DB D1 database.");
  return db;
}

function mapStored(row: Record<string, unknown>): StoredPost {
  let tags: string[] = [];
  try {
    tags = JSON.parse(String(row.tags_json || "[]"));
  } catch {
    tags = [];
  }
  return {
    id: String(row.id),
    title: String(row.title || ""),
    slug: String(row.slug || ""),
    content: String(row.content || ""),
    author: String(row.author || "Vobels"),
    category: String(row.category || "General"),
    coverImage: String(row.cover_image || "/default-cover.jpg"),
    publishDate: String(row.publish_date || ""),
    snippet: String(row.snippet || ""),
    tags,
    draft: Number(row.draft) === 1,
    source: "api",
  };
}

export async function loadContentPosts() {
  const entries = await getCollection("blog");
  return entries.map((entry) => ({
    id: `md-${entry.id}`,
    title: entry.data.title,
    slug: entry.id.replace(/\.(md|mdx)$/, ""),
    content: entry.body || "",
    author: entry.data.author,
    category: entry.data.category,
    coverImage: entry.data.image?.src || "/default-cover.jpg",
    publishDate: entry.data.publishDate,
    snippet: entry.data.snippet,
    tags: entry.data.tags || [],
    draft: entry.data.draft || false,
    source: "content" as const,
  }));
}

export async function getAllPosts() {
  const [contentPosts, stored] = await Promise.all([
    loadContentPosts(),
    database().prepare("SELECT * FROM blog_posts ORDER BY publish_date DESC").all<Record<string, unknown>>(),
  ]);
  return [...contentPosts, ...stored.results.map(mapStored)].sort(
    (a, b) => new Date(b.publishDate).getTime() - new Date(a.publishDate).getTime(),
  );
}

export async function getPostById(id: string) {
  const row = await database().prepare("SELECT * FROM blog_posts WHERE id = ?")
    .bind(id).first<Record<string, unknown>>();
  return row ? mapStored(row) : null;
}

export async function getPostBySlug(slug: string) {
  const contentPosts = await loadContentPosts();
  const contentPost = contentPosts.find((post) => post.slug === slug);
  if (contentPost) return contentPost;

  const row = await database().prepare("SELECT * FROM blog_posts WHERE slug = ? AND draft = 0")
    .bind(slug).first<Record<string, unknown>>();
  return row ? mapStored(row) : null;
}

export async function createApiPost(body: Record<string, unknown>) {
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : "";
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 100000) : "";
  if (!title || !content) throw new Error("Title and content are required.");

  const baseSlug = title.toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 160);
  if (!baseSlug) throw new Error("Please use a title that can form a URL slug.");

  let slug = baseSlug;
  let suffix = 2;
  while (await database().prepare("SELECT id FROM blog_posts WHERE slug = ?").bind(slug).first()) {
    slug = `${baseSlug}-${suffix++}`;
  }

  const id = crypto.randomUUID();
  const publishDate = new Date().toISOString();
  const author = typeof body.author === "string" ? body.author.trim().slice(0, 120) : "Vobels";
  const category = typeof body.category === "string" ? body.category.trim().slice(0, 100) : "General";
  const coverImage = typeof body.coverImage === "string" ? body.coverImage.trim().slice(0, 2000) : "/default-cover.jpg";
  const snippet = content.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").slice(0, 160).trim() || title;
  await database().prepare(
    "INSERT INTO blog_posts (id, title, slug, content, author, category, cover_image, publish_date, snippet, tags_json, draft) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)",
  ).bind(id, title, slug, content, author || "Vobels", category || "General", coverImage || "/default-cover.jpg", publishDate, snippet, JSON.stringify(Array.isArray(body.tags) ? body.tags.slice(0, 20) : [])).run();

  return getPostById(id);
}

export async function updateApiPost(id: string, body: Record<string, unknown>) {
  const existing = await getPostById(id);
  if (!existing) return null;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 180) : existing.title;
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 100000) : existing.content;
  const author = typeof body.author === "string" ? body.author.trim().slice(0, 120) : existing.author;
  const category = typeof body.category === "string" ? body.category.trim().slice(0, 100) : existing.category;
  const coverImage = typeof body.coverImage === "string" ? body.coverImage.trim().slice(0, 2000) : existing.coverImage;
  const snippet = content.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").slice(0, 160).trim() || title;
  await database().prepare(
    "UPDATE blog_posts SET title = ?, content = ?, author = ?, category = ?, cover_image = ?, snippet = ? WHERE id = ?",
  ).bind(title, content, author, category, coverImage, snippet, id).run();
  return getPostById(id);
}

export async function deleteApiPost(id: string) {
  const result = await database().prepare("DELETE FROM blog_posts WHERE id = ?").bind(id).run();
  return result;
}
