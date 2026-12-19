type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<unknown>;
};
type D1DatabaseLike = { prepare(query: string): D1Statement };

export async function enforceRateLimit(
  db: D1DatabaseLike,
  scope: string,
  clientIp: string,
  limit: number,
  windowSeconds: number,
) {
  const now = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(now / windowSeconds) * windowSeconds;
  const material = new TextEncoder().encode(`${scope}:${clientIp || "unknown"}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", material));
  const key = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");

  // Keep the shared limiter table bounded; raw IPs are never stored.
  await db.prepare("DELETE FROM request_rate_limits WHERE window_start < ?")
    .bind(now - 86400).run();

  await db.prepare(
    "INSERT INTO request_rate_limits (rate_key, window_start, hit_count) VALUES (?, ?, 1) " +
    "ON CONFLICT(rate_key) DO UPDATE SET " +
    "hit_count = CASE WHEN request_rate_limits.window_start = excluded.window_start " +
    "THEN request_rate_limits.hit_count + 1 ELSE 1 END, " +
    "window_start = excluded.window_start",
  ).bind(key, windowStart).run();

  const row = await db.prepare(
    "SELECT hit_count FROM request_rate_limits WHERE rate_key = ? AND window_start = ?",
  ).bind(key, windowStart).first<{ hit_count: number }>();

  const count = Number(row?.hit_count || 0);
  return {
    allowed: count <= limit,
    retryAfter: Math.max(1, windowStart + windowSeconds - now),
    remaining: Math.max(0, limit - count),
  };
}

export async function readJsonBodyLimited(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) throw new Error("BODY_TOO_LARGE");
  if (!request.body) throw new Error("INVALID_BODY");

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("BODY_TOO_LARGE");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("INVALID_BODY");
  return parsed as Record<string, unknown>;
}
