/* 公共 CORS 白名单工具（_ 前缀不作为 Pages 路由）。metrics.js 为公开源，不接本文件。 */

export const SITE_HOSTS = new Set(["www.guiyun.org", "guiyun.org", "guiyunji.pages.dev", "localhost", "127.0.0.1"]);

export function isAllowedOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return SITE_HOSTS.has(host) || host.endsWith(".guiyunji.pages.dev");
  } catch {
    return false;
  }
}

export function corsHeaders(request, allowHeaders = "Content-Type, Authorization") {
  const h = { Vary: "Origin" };
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (SITE_HOSTS.has(host) || host.endsWith(".guiyunji.pages.dev")) {
        h["Access-Control-Allow-Origin"] = origin;
        h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
        h["Access-Control-Allow-Headers"] = allowHeaders;
        h["Access-Control-Max-Age"] = "86400";
      }
    } catch {}
  }
  return h;
}
