/**
 * 归云集 · 阅读量与点赞接口（Cloudflare Pages Functions + D1）
 *
 * GET  /api/metrics?path=/posts/xxx/      → { ok, views, likes, liked }
 * GET  /api/metrics?paths=/a/,/b/         → { ok, counts: { "/a/": {views,likes} } }
 * POST /api/metrics  { path, action }     → { ok, counted, views, likes, liked }
 *
 * 计数规则（与老刘博客 cf-comments 同一套路）：
 *   阅读：同一访客同一篇每天只记一次（day = UTC 日期）
 *   点赞：同一访客同一篇终身只记一次
 * 访客标识 = HMAC(盐, IP + UA) 取前 16 字节，库里不存明文 IP。
 * 增量由 D1 触发器 page_visitors_ai 维护，避免并发读写打架。
 */

const SALT = "guiyun-metrics-v1-6f2b9d47ac1e";

/* 只统计真正带指标位的栏目，挡住拿任意 path 灌表 */
const PREFIXES = ["/posts/", "/lexicon/", "/shiling/", "/about/"];

/* 站内来源白名单；Host 头可伪造，只用来减少外部站点直连，不作为唯一防线 */
const SITE_HOSTS = new Set([
  "www.guiyun.org",
  "guiyun.org",
  "guiyunji.pages.dev",
  "localhost",
  "127.0.0.1",
]);

const enc = new TextEncoder();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function bad(msg, code, status = 400) {
  return json({ ok: false, error: msg, code }, status);
}

/* 有 Origin 就必须是本站（跨站脚本灌水挡在外面）；没有 Origin 的（curl、同源导航）放行 */
function originAllowed(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return SITE_HOSTS.has(host) || host.endsWith(".guiyunji.pages.dev");
  } catch {
    return false;
  }
}

/* 路径：站内绝对路径，去查询串与锚点，最短最长限制，不允许空白与控制字符 */
function cleanPath(raw) {
  let p = String(raw || "").trim();
  if (!p) return "";
  const cut = p.search(/[?#]/);
  if (cut >= 0) p = p.slice(0, cut);
  if (!p.startsWith("/")) p = "/" + p;
  if (p.length > 200) return "";
  if (/[\s\u0000-\u001f\u007f]/.test(p)) return "";
  if (!PREFIXES.some((pre) => p.startsWith(pre))) return "";
  return p;
}

async function visitorHash(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
  const ua = (request.headers.get("user-agent") || "").slice(0, 200);
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(SALT),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("metrics:" + ip + ":" + ua));
  return [...new Uint8Array(sig)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

async function readOne(env, path, visitor) {
  const row = await env.DB.prepare("SELECT views, likes FROM page_metrics WHERE path = ?1")
    .bind(path)
    .first();
  const liked = visitor
    ? await env.DB.prepare(
        "SELECT 1 AS hit FROM page_visitors WHERE path = ?1 AND visitor = ?2 AND kind = 'like' LIMIT 1"
      )
        .bind(path, visitor)
        .first()
    : null;
  return { views: row?.views || 0, likes: row?.likes || 0, liked: !!liked };
}

export async function onRequestGet({ request, env }) {
  if (!originAllowed(request)) return json({ ok: false, error: "forbidden" }, 403);

  const url = new URL(request.url);
  const one = cleanPath(url.searchParams.get("path"));

  try {
    if (one) {
      const visitor = await visitorHash(request);
      const m = await readOne(env, one, visitor);
      return json({ ok: true, path: one, views: m.views, likes: m.likes, liked: m.liked });
    }

    const many = String(url.searchParams.get("paths") || "")
      .split(",")
      .map(cleanPath)
      .filter(Boolean)
      .slice(0, 50);

    if (!many.length) return bad("缺少 path 或 paths 参数", "bad_path");

    const marks = many.map((_, i) => "?" + (i + 1)).join(",");
    const { results } = await env.DB.prepare(
      "SELECT path, views, likes FROM page_metrics WHERE path IN (" + marks + ")"
    )
      .bind(...many)
      .all();

    const counts = {};
    for (const p of many) counts[p] = { views: 0, likes: 0 };
    for (const r of results || []) counts[r.path] = { views: r.views, likes: r.likes };
    return json({ ok: true, counts });
  } catch (e) {
    return json({ ok: false, error: "db_error" }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ ok: false, error: "forbidden" }, 403);

  const ctype = (request.headers.get("content-type") || "").toLowerCase();
  if (!ctype.includes("application/json")) return bad("需要 application/json", "bad_ctype", 415);

  const raw = await request.text();
  if (raw.length > 1024) return bad("请求过大", "too_large", 413);

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("请求格式错误", "bad_json");
  }

  const path = cleanPath(body?.path);
  const action = String(body?.action || "");
  if (!path) return bad("路径不合法", "bad_path");
  if (action !== "view" && action !== "like") return bad("不支持的操作", "bad_action");

  const visitor = await visitorHash(request);
  const day = action === "view" ? today() : "";

  try {
    const res = await env.DB.prepare(
      "INSERT OR IGNORE INTO page_visitors(path, visitor, kind, day) VALUES(?1, ?2, ?3, ?4)"
    )
      .bind(path, visitor, action, day)
      .run();

    const counted = (res?.meta?.changes || 0) > 0;

    // 过期阅读记录只留最近 400 天；点数时按 5% 概率顺带清理，别把每次请求都拖成全表扫
    if (action === "view" && counted && Math.random() < 0.05) {
      await env.DB.prepare(
        "DELETE FROM page_visitors WHERE kind = 'view' AND day < date('now', '-400 days')"
      ).run();
    }

    const m = await readOne(env, path, visitor);
    return json({
      ok: true,
      path,
      counted,
      views: m.views,
      likes: m.likes,
      liked: action === "like" ? true : m.liked,
    });
  } catch (e) {
    return json({ ok: false, error: "db_error" }, 500);
  }
}
