/**
 * 归云集 · 归云居存档接口（Cloudflare Pages Functions + D1）
 *
 * POST /api/guiyunju  { action: "load" }        Authorization: Bearer <token>
 *                  → { ok, email, found, data, rev, updatedAt }
 * POST /api/guiyunju  { action: "save", data, baseRev }  Authorization: Bearer <token>
 *                  → { ok, rev, updatedAt, email }（baseRev 与云端不符返回 409 rev_conflict）
 *
 * 登录：先调同项目 /api/yizhan 的 auth_request / auth_verify 拿令牌（邮箱 6 位验证码），
 * 与归云驿站共用 yz_sessions；邮箱只从令牌里取，不再认请求体里自报的邮箱。
 * 库里只放田亩、仓库、食谱进度，不放任何私人信息。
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

function json(data, status = 200, request) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (request) Object.assign(headers, corsHeaders(request));
  return new Response(JSON.stringify(data), { status, headers });
}

function bearer(request) {
  const h = request.headers.get("authorization") || "";
  const m = /^Bearer\s+([a-f0-9]{20,80})$/i.exec(h.trim());
  return m ? m[1].toLowerCase() : "";
}

async function sessionEmail(env, request, now) {
  const token = bearer(request);
  if (!token) return "";
  const s = await env.DB.prepare("SELECT email, expires_at FROM yz_sessions WHERE token = ?1").bind(token).first();
  if (!s || s.expires_at < now) return "";
  return s.email;
}

function bad(msg, code, status = 400, request) {
  return json({ ok: false, error: msg, code }, status, request);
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
    h["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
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
  if (!originAllowed(request)) return json({ ok: false, error: "forbidden" }, 403, request);

  const ctype = (request.headers.get("content-type") || "").toLowerCase();
  if (!ctype.includes("application/json")) return bad("需要 application/json", "bad_ctype", 415, request);

  const raw = await request.text();
  if (raw.length > MAX_SAVE_BYTES + 4096) return bad("存档过大", "too_large", 413, request);

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("请求格式错误", "bad_json", 400, request);
  }

  const action = String(body?.action || "");
  if (action !== "load" && action !== "save") return bad("不支持的操作", "bad_action", 400, request);

  try {
    const email = await sessionEmail(env, request, Date.now());
    if (!email) {
      return json({ ok: false, error: "请先用邮箱验证码登录", code: "unauth" }, 401, request);
    }
    if (action === "load") {
      const row = await env.DB.prepare(
        "SELECT data, rev, updated_at FROM gyj_saves WHERE email = ?1"
      )
        .bind(email)
        .first();
      if (!row) return json({ ok: true, email, found: false, data: null, rev: 0, updatedAt: 0 }, 200, request);
      let data = null;
      try {
        data = JSON.parse(row.data);
      } catch {
        data = null;
      }
      return json({ ok: true, email, found: !!data, data, rev: row.rev, updatedAt: row.updated_at }, 200, request);
    }

    if (action === "save") {
      const data = body?.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        return bad("存档格式不对", "bad_data", 400, request);
      }
      const baseRev = body?.baseRev;
      if (!Number.isInteger(baseRev) || baseRev < 0) {
        return bad("存档版本缺失，请刷新后重试", "bad_rev", 400, request);
      }
      const text = JSON.stringify(data);
      if (new TextEncoder().encode(text).length > MAX_SAVE_BYTES) {
        return bad("存档过大", "too_large", 413, request);
      }
      const now = Date.now();
      /* 用两分支单语句 CAS（D1 上 INSERT...SELECT...ON CONFLICT 实测更新分支会不生效）：
         baseRev=0 仅允许首次建档；baseRev>0 必须精确匹配当前 rev。 */
      const stmt = baseRev === 0
        ? env.DB.prepare(
            "INSERT INTO gyj_saves(email, data, rev, created_at, updated_at) VALUES(?1, ?2, 1, ?3, ?3) " +
            "ON CONFLICT(email) DO NOTHING"
          ).bind(email, text, now)
        : env.DB.prepare(
            "UPDATE gyj_saves SET data = ?2, rev = rev + 1, updated_at = ?3 WHERE email = ?1 AND rev = ?4"
          ).bind(email, text, now, baseRev);
      const r = await stmt.run();
      if (!r.meta || r.meta.changes !== 1) {
        const cur = await env.DB.prepare("SELECT rev, updated_at FROM gyj_saves WHERE email = ?1")
          .bind(email)
          .first();
        return json({
          ok: false,
          code: "rev_conflict",
          error: "云端存档已有新进度",
          rev: cur ? cur.rev : 0,
          updatedAt: cur ? cur.updated_at : 0,
        }, 409, request);
      }
      return json({ ok: true, rev: baseRev + 1, updatedAt: now, email }, 200, request);
    }

    return bad("不支持的操作", "bad_action", 400, request);
  } catch (e) {
    return json({ ok: false, error: "db_error" }, 500, request);
  }
}

export async function onRequest(context) {
  return json({ ok: false, error: "method_not_allowed" }, 405, context && context.request);
}
