/**
 * 归云集 · 归云居存档接口（Cloudflare Pages Functions + D1）
 *
 * POST /api/guiyunju  { action: "load", email }
 *                  → { ok, found, data, rev, updatedAt }
 * POST /api/guiyunju  { action: "save", email, data }
 *                  → { ok, rev, updatedAt }
 *
 * 只凭邮箱区分存档，不设口令：库里只放田亩、仓库、食谱进度，不放任何私人信息。
 * 存档是客户端算好的 JSON 对象，服务端只做大小与格式把关，不做游戏规则校验
 * （没有排行、交易，改档只骗自己）。
 */

const SITE_HOSTS = new Set([
  "www.guiyun.org",
  "guiyun.org",
  "guiyunji.pages.dev",
  "localhost",
  "127.0.0.1",
]);

/* D1 一行一条 JSON 存档；单行上限 2MB，这里放到 512KB，手记记几年也够 */
const MAX_SAVE_BYTES = 512 * 1024;
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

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

function cleanEmail(raw) {
  const e = String(raw || "").trim().toLowerCase();
  if (!e || e.length > 254 || !EMAIL_RE.test(e)) return "";
  return e;
}

function corsHeaders(request) {
  const h = { "Vary": "Origin" };
  const origin = request.headers.get("origin");
  if (origin && originAllowed(request)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function onRequestPost(ctx) {
  const res = await handlePost(ctx);
  const headers = new Headers(res.headers);
  const extra = corsHeaders(ctx.request);
  for (const k of Object.keys(extra)) headers.set(k, extra[k]);
  return new Response(res.body, { status: res.status, headers });
}

async function handlePost({ request, env }) {
  if (!originAllowed(request)) return json({ ok: false, error: "forbidden" }, 403);

  const ctype = (request.headers.get("content-type") || "").toLowerCase();
  if (!ctype.includes("application/json")) return bad("需要 application/json", "bad_ctype", 415);

  const raw = await request.text();
  if (raw.length > MAX_SAVE_BYTES + 4096) return bad("存档过大", "too_large", 413);

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("请求格式错误", "bad_json");
  }

  const email = cleanEmail(body?.email);
  if (!email) return bad("邮箱格式不对", "bad_email");
  const action = String(body?.action || "");

  try {
    if (action === "load") {
      const row = await env.DB.prepare(
        "SELECT data, rev, updated_at FROM gyj_saves WHERE email = ?1"
      )
        .bind(email)
        .first();
      if (!row) return json({ ok: true, found: false, data: null, rev: 0, updatedAt: 0 });
      let data = null;
      try {
        data = JSON.parse(row.data);
      } catch {
        data = null;
      }
      return json({ ok: true, found: !!data, data, rev: row.rev, updatedAt: row.updated_at });
    }

    if (action === "save") {
      const data = body?.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        return bad("存档格式不对", "bad_data");
      }
      const text = JSON.stringify(data);
      if (new TextEncoder().encode(text).length > MAX_SAVE_BYTES) {
        return bad("存档过大", "too_large", 413);
      }
      const now = Date.now();
      await env.DB.prepare(
        "INSERT INTO gyj_saves(email, data, rev, created_at, updated_at) VALUES(?1, ?2, 1, ?3, ?3) " +
          "ON CONFLICT(email) DO UPDATE SET data = ?2, rev = gyj_saves.rev + 1, updated_at = ?3"
      )
        .bind(email, text, now)
        .run();
      const row = await env.DB.prepare("SELECT rev, updated_at FROM gyj_saves WHERE email = ?1")
        .bind(email)
        .first();
      return json({ ok: true, rev: row?.rev || 1, updatedAt: row?.updated_at || now });
    }

    return bad("不支持的操作", "bad_action");
  } catch (e) {
    return json({ ok: false, error: "db_error" }, 500);
  }
}

export async function onRequest() {
  return json({ ok: false, error: "method_not_allowed" }, 405);
}
