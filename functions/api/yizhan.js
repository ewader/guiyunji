/**
 * 归云驿站 1.0 · 接口（Cloudflare Pages Functions + D1，绑定名 DB）
 *
 * POST /api/yizhan   { action, ...payload }
 * 登录态：Authorization: Bearer <token>（邮箱 + 6 位验证码换来的会话，30 天有效）
 *
 * 无会话可调：state（游客只读）、auth_request、auth_verify
 * 有会话可调：join / post_note / delete_note / publish_shelf / delete_shelf / send_letter /
 *   read_letter / pick_lost / resolve_pick / post_wall / post_tea / tea_reply /
 *   journal_add / journal_delete / buy_stamp / buy_prop / sell / visit / report / set_doorplate / logout
 * 除 auth_* 与 logout 外，成功都返回完整的 state（前端直接整包替换）。
 *
 * 环境变量：
 *   DB（D1 绑定，必须）
 *   RESEND_API_KEY（Resend 发验证码；本地 dev 且未配 key 时验证码返回在 devCode 里）
 *   YZ_MAIL_FROM（发件人，如「归云驿站 <yizhan@guiyun.org>」，域名需在 Resend 验证）
 *   YZ_DAY_SECONDS（可选，一「日」多少秒，默认 86400；仅 YZ_DEV='1' 时生效）
 *   YZ_DEV（可选，'1' 时允许 localhost 返回 devCode、send_letter 带 forceLose 强制丢信，便于测试）
 */

import { CROP_NAMES, DISH_NAMES, SELL_TIER2, PAPER_CATALOG, PROP_CATALOG, DOORPLATE_CATALOG, ACHIEVEMENT_CATALOG } from "./_catalog.js";
import { STATIONS, HUB, TERM_WINDOWS } from "./_world.js";
import { SITE_HOSTS, corsHeaders } from "./_cors.js";
const MAX_BODY = 16 * 1024;
const HOUR = 3600000;
const REAL_DAY = 86400000;

const THEMES = ["山中来信", "四时来信", "读书札记", "闲谈杂记"];
const SIGNS = ["留笺", "投宿", "过客"];
const SHED_COUNT = 5;
const KS = [1, 2, 4, 8];
const SELL_GAINS = [1, 2, 6];

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const ALIAS_RE = /^[\u4e00-\u9fa5A-Za-z0-9_]{2,8}$/;
const CONTACT_RE = /(https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[a-z]{2,}|\d{7,}|加我|微信|威信|薇信|vx|wx|qq)/i;
const BANNED_RE = /(色情|约炮|嫖娼|博彩|下注|赌博|裸聊|办证|代考|加微|加V|加v|外围|反动|法轮)/;

/* 归云居作物 / 熟食 id → 名称由 ./_catalog.js 提供；驿市：二文档 2 文，寻常菜蔬 1 文，熟食 6 文 */
function cropGain(id) { return SELL_TIER2.has(id) ? 2 : 1; }

/* ============ 路网 ============ */
const HUBS = [3, 9, 15, 21];
const ADJ = Array.from({ length: 25 }, () => []);
for (let i = 0; i < 24; i++) { const j = (i + 1) % 24; ADJ[i].push(j); ADJ[j].push(i); }
HUBS.forEach(h => { ADJ[24].push(h); ADJ[h].push(24); });
function pathBetween(a, b) {
  if (a === b) return [a];
  const prev = new Array(25).fill(-1);
  const q = [a]; prev[a] = a;
  for (let qi = 0; qi < q.length; qi++) {
    const u = q[qi]; if (u === b) break;
    for (const v of ADJ[u]) if (prev[v] === -1) { prev[v] = u; q.push(v); }
  }
  const p = []; let cur = b;
  while (cur !== a) { p.push(cur); cur = prev[cur]; }
  p.push(a); return p.reverse();
}
function hopsOf(a, b) { return a === b ? 1 : pathBetween(a, b).length - 1; }
function stJie(i) { return i === 24 ? "归云" : STATIONS[i].jie; }
function stName(i) { return i === 24 ? "归云驿" : STATIONS[i].name; }
function stResident(i) { return i === 24 ? HUB.resident : STATIONS[i].resident; }
function stBrief(i) { return i === 24 ? HUB.brief : STATIONS[i].brief; }
function npcYicheng(i) { return i === 24 ? "总驿丞" : STATIONS[i].jie + "驿丞"; }

/* ============ 小工具 ============ */
function dayMs(env) {
  if (env.YZ_DEV !== "1") return REAL_DAY;
  const v = Number(env.YZ_DAY_SECONDS || 86400);
  return Math.max(1, isFinite(v) ? v : 86400) * 1000;
}
function dayKey(now) { return new Date(now + 8 * HOUR).toISOString().slice(0, 10); }
function dayStart(now) { return Math.floor((now + 8 * HOUR) / REAL_DAY) * REAL_DAY - 8 * HOUR; }
function rnd(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
function hash32(n) { let x = (Math.imul(n | 0, 2654435761)) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; x = Math.imul(x, 3266489917) >>> 0; x ^= x >>> 16; return x >>> 0; }
function hex(bytes) { return [...bytes].map(b => b.toString(16).padStart(2, "0")).join(""); }
function randToken() { const a = new Uint8Array(24); crypto.getRandomValues(a); return hex(a); }
function randCode() { const a = new Uint8Array(4); crypto.getRandomValues(a); return String(100000 + (new DataView(a.buffer).getUint32(0) % 900000)); }
function cleanStr(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max + 1); }
function oneLine(v, max) { return cleanStr(v, max).replace(/\s+/g, " "); }
function badText(...parts) { return parts.some(t => CONTACT_RE.test(t) || BANNED_RE.test(t)); }

function json(data, status = 200, request) {
  const headers = Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, request ? corsHeaders(request) : {});
  return new Response(JSON.stringify(data), { status, headers });
}
function fail(msg, status = 400, code) { const e = new Error(msg); e.user = msg; e.status = status; if (code) e.code = code; throw e; }

function clientIp(request) {
  const cf = (request.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf;
  const xf = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return xf || "unknown";
}
function isLocalDev(request, env) {
  if (env.YZ_DEV !== "1") return false;
  const h = new URL(request.url).hostname;
  return h === "localhost" || h === "127.0.0.1";
}
async function hitRate(env, bucket, windowMs, maxHits, now) {
  const r = await env.DB.prepare(
    "INSERT INTO yz_rate_limits(bucket,window_start,hits) VALUES(?1,?2,1) ON CONFLICT(bucket) DO UPDATE SET " +
    "window_start=CASE WHEN yz_rate_limits.window_start <= ?3 THEN ?2 ELSE yz_rate_limits.window_start END, " +
    "hits=CASE WHEN yz_rate_limits.window_start <= ?3 THEN 1 ELSE yz_rate_limits.hits+1 END " +
    "WHERE yz_rate_limits.window_start <= ?3 OR yz_rate_limits.hits < ?4"
  ).bind(bucket, now, now - windowMs, maxHits).run();
  return !!(r && r.meta && r.meta.changes === 1);
}
async function settleThrottled(env, now) {
  if (await hitRate(env, "settle_all", 20000, 1, now)) await settleAll(env, now);
}

export async function onRequestOptions({ request }) { return new Response(null, { status: 204, headers: corsHeaders(request) }); }
export async function onRequestPost(ctx) {
  const res = await handlePost(ctx);
  const headers = new Headers(res.headers);
  const extra = corsHeaders(ctx.request);
  Object.keys(extra).forEach(k => headers.set(k, extra[k]));
  return new Response(res.body, { status: res.status, headers });
}
export async function onRequest() { return json({ ok: false, error: "method_not_allowed" }, 405); }

/* ============ 入口 ============ */
async function handlePost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "未绑定 D1 数据库" }, 500, request);
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (!(SITE_HOSTS.has(host) || host.endsWith(".guiyunji.pages.dev"))) return json({ ok: false, error: "forbidden" }, 403, request);
    } catch { return json({ ok: false, error: "forbidden" }, 403, request); }
  }
  const ctype = (request.headers.get("content-type") || "").toLowerCase();
  if (!ctype.includes("application/json")) return json({ ok: false, error: "需要 application/json" }, 415, request);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: "请求过大" }, 413, request);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "请求格式错误" }, 400, request); }
  const action = String(body && body.action || "");
  const now = Date.now();

  try {
    if (action === "auth_request") return await authRequest(env, body, request, now);
    if (action === "auth_verify") return await authVerify(env, body, request, now);
    if (action === "logout") return await logout(env, request, request, now);
    await ensureSeed(env, now);
    const auth = await getAuth(env, request, now);
    if (action === "summary") {
      if ((request.headers.get("authorization") || "").trim() && !auth) {
        return json({ ok: false, error: "登录已过期，请重新验证邮箱", code: "unauth" }, 401, request);
      }
      return json(Object.assign({ ok: true }, await buildSummary(env, auth ? auth.email : null, now)), 200, request);
    }
    if (action === "state") {
      if ((request.headers.get("authorization") || "").trim() && !auth) {
        return json({ ok: false, error: "登录已过期，请重新验证邮箱", code: "unauth" }, 401, request);
      }
      await settleThrottled(env, now);
      return json(Object.assign({ ok: true }, await buildState(env, auth ? auth.email : null, now)), 200, request);
    }
    /* 首页「今日驿笺」：只给公开的最近几笺、几封信，不带邮箱与全量数据 */
    if (action === "home") {
      const notesRes = await env.DB.prepare("SELECT id, sign, text, alias, station, at FROM yz_notes WHERE status = 'ok' ORDER BY at DESC LIMIT 3").all();
      const shelfRes = await env.DB.prepare("SELECT id, title, theme, body, alias, station, at FROM yz_shelf WHERE status = 'ok' ORDER BY at DESC LIMIT 2").all();
      return json({ ok: true, now, notes: notesRes.results || [], shelf: shelfRes.results || [] }, 200, request);
    }
    if (!auth) fail("请先登录（邮箱验证码）", 401, "unauth");
    const fn = MUTATIONS[action];
    if (!fn) fail("不支持的操作", 400);
    if (auth.player.banned_until && auth.player.banned_until > now) fail("这个账号暂时被停用，过些日子再来", 403);
    if (action !== "visit") await settleThrottled(env, now);
    const ret = await fn(env, auth, body, now);
    if (action === "visit") return json({ ok: true }, 200, request);
    const st = await buildState(env, auth.email, now, { withAwarded: true });
    if (ret && typeof ret === "object") Object.assign(st, ret);
    return json(Object.assign({ ok: true }, st), 200, request);
  } catch (e) {
    if (e && e.user) {
      const status = e.status || 400;
      const payload = { ok: false, error: e.user };
      if (e.code) payload.code = e.code;
      else if (status === 401) payload.code = "unauth";
      return json(payload, status, request);
    }
    console.error("yizhan error", action, e && e.stack || e);
    return json({ ok: false, error: "服务暂时不可用，稍后再试" }, 500, request);
  }
}

/* ============ 登录 ============ */
async function sendMail(env, to, code) {
  const key = env.RESEND_API_KEY;
  if (!key) return false;
  const from = env.YZ_MAIL_FROM || "归云驿站 <onboarding@resend.dev>";
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: [to], subject: "归云驿站 · 登录验证码",
        text: "归云驿站 · 登录验证码\n\n" + code + "\n\n十分钟内有效。若不是你本人操作，忽略这封邮件即可。\n山路迢迢，来者皆是客。"
      })
    });
    if (!r.ok) { console.error("resend failed", r.status, await r.text().catch(() => "")); return false; }
    return true;
  } catch (e) { console.error("resend error", e); return false; }
}

async function authRequest(env, body, request, now) {
  const email = String(body.email || "").trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) fail("邮箱格式不对");
  const ip = clientIp(request);
  if (!(await hitRate(env, "auth_req_ip:" + ip, HOUR, 20, now))) {
    fail("这一小时请求发得太频繁了，请稍后再试", 429, "rate_limited");
  }
  const dev = isLocalDev(request, env);
  if (!env.RESEND_API_KEY && !dev) {
    return json({ ok: false, error: "邮件服务暂未配置，稍后再试" }, 503, request);
  }
  await env.DB.prepare("DELETE FROM yz_auth_codes WHERE expires_at < ?1").bind(now).run();
  const code = randCode();
  const exp = now + 10 * 60 * 1000;
  const res = await env.DB.prepare(
    "INSERT INTO yz_auth_codes(email,code,expires_at,created_at,attempts) VALUES(?1,?2,?3,?4,0) " +
    "ON CONFLICT(email) DO UPDATE SET code=excluded.code, expires_at=excluded.expires_at, created_at=excluded.created_at, attempts=0 " +
    "WHERE yz_auth_codes.created_at <= ?5"
  ).bind(email, code, exp, now, now - 55000).run();
  if (!res.meta || res.meta.changes !== 1) {
    /* 55 秒冷却中：已有并发请求发出，绝不把公网验证码泄露给响应 */
    const row = await env.DB.prepare("SELECT code, created_at, expires_at FROM yz_auth_codes WHERE email = ?1").bind(email).first();
    const base = row ? row.created_at : now;
    const wait = Math.max(1, Math.ceil((55 * 1000 - Math.max(0, now - base)) / 1000));
    const payload = { ok: true, sent: false, already: true, wait };
    if (dev && row && row.expires_at > now) payload.devCode = row.code;
    return json(payload, 200, request);
  }
  /* 只有真正占位准备发信时才计入邮箱小时发信额度；冷却中的 already 查询不扣配额 */
  if (!(await hitRate(env, "auth_req_email:" + email, HOUR, 6, now))) {
    await env.DB.prepare("DELETE FROM yz_auth_codes WHERE email=?1 AND code=?2 AND created_at=?3").bind(email, code, now).run();
    fail("这一小时发得太多了，歇会儿再来", 429, "rate_limited");
  }
  if (env.RESEND_API_KEY) {
    const ok = await sendMail(env, email, code);
    if (!ok) {
      /* 只回滚自己这次占位的码，避免误删并发新码，也不留下假冷却 */
      await env.DB.prepare("DELETE FROM yz_auth_codes WHERE email=?1 AND code=?2 AND created_at=?3").bind(email, code, now).run();
      fail("验证码邮件没寄出去，稍后再试", 502);
    }
    return json({ ok: true, sent: true }, 200, request);
  }
  /* 仅本地 YZ_DEV=1 且 localhost/127.0.0.1 走到这里 */
  return json({ ok: true, sent: false, devCode: code }, 200, request);
}

async function authVerify(env, body, request, now) {
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  if (!EMAIL_RE.test(email)) fail("邮箱格式不对");
  if (!/^\d{6}$/.test(code)) fail("验证码是 6 位数字");
  if (!(await hitRate(env, "auth_verify_ip:" + clientIp(request), 10 * 60 * 1000, 60, now))) {
    fail("尝试次数太多，请十分钟后再试", 429, "rate_limited");
  }
  const del = await env.DB.prepare("DELETE FROM yz_auth_codes WHERE email=?1 AND code=?2 AND expires_at >= ?3 AND attempts < 8")
    .bind(email, code, now).run();
  if (!del.meta || del.meta.changes !== 1) {
    const row = await env.DB.prepare("SELECT attempts FROM yz_auth_codes WHERE email = ?1 AND expires_at >= ?2").bind(email, now).first();
    if (row) {
      await env.DB.prepare("UPDATE yz_auth_codes SET attempts = attempts + 1 WHERE email=?1 AND expires_at>=?2 AND attempts < 8").bind(email, now).run();
    }
    await env.DB.prepare("DELETE FROM yz_auth_codes WHERE email = ?1 AND expires_at < ?2").bind(email, now).run();
    if (row && row.attempts + 1 >= 8) fail("错误次数太多，请重新发一封");
    fail("验证码不对");
  }
  await env.DB.prepare("INSERT INTO yz_players (email, joined_at, last_seen, created_at) VALUES (?1, NULL, ?2, ?2) ON CONFLICT(email) DO NOTHING").bind(email, now).run();
  await env.DB.prepare("SELECT email FROM yz_players WHERE email = ?1").bind(email).first();
  const token = randToken();
  await env.DB.prepare("INSERT INTO yz_sessions (token, email, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(token, email, now + 30 * REAL_DAY, now).run();
  await env.DB.prepare("DELETE FROM yz_auth_codes WHERE email = ?1 AND expires_at < ?2").bind(email, now).run();
  await env.DB.prepare("DELETE FROM yz_sessions WHERE expires_at < ?1").bind(now).run();
  return json({ ok: true, token }, 200, request);
}

async function logout(env, request, req, now) {
  const token = bearer(request);
  if (token) await env.DB.prepare("DELETE FROM yz_sessions WHERE token = ?1").bind(token).run();
  return json({ ok: true }, 200, request);
}

function bearer(request) {
  const h = request.headers.get("authorization") || "";
  const m = /^Bearer\s+([a-f0-9]{20,80})$/i.exec(h.trim());
  return m ? m[1].toLowerCase() : "";
}
async function getAuth(env, request, now) {
  const token = bearer(request);
  if (!token) return null;
  const s = await env.DB.prepare("SELECT email, expires_at FROM yz_sessions WHERE token = ?1").bind(token).first();
  if (!s || s.expires_at < now) return null;
  const p = await env.DB.prepare("SELECT * FROM yz_players WHERE email = ?1").bind(s.email).first();
  if (!p) return null;
  return { email: s.email, player: p };
}

/* ============ 内置样例（首次运行灌一次） ============ */
async function ensureSeed(env, now) {
  const seeded = await env.DB.prepare("SELECT v FROM yz_meta WHERE k = 'seed_v'").first();
  if (seeded && seeded.v === "1") return;
  /* 原子锁防并发首访重复灌种子（30 秒未完成视为上次异常遗留，可抢占） */
  const lockVal = String(now) + ":" + randToken().slice(0, 8);
  const lock = await env.DB.prepare(
    "INSERT INTO yz_meta (k, v) VALUES ('seed_lock', ?1) ON CONFLICT(k) DO UPDATE SET v = ?1 WHERE CAST(yz_meta.v AS INTEGER) < ?2"
  ).bind(lockVal, now - 30000).run();
  if (!lock.meta || lock.meta.changes !== 1) return;
  try {
    const again = await env.DB.prepare("SELECT v FROM yz_meta WHERE k = 'seed_v'").first();
    if (again && again.v === "1") return;
    await seedBody(env, now);
    await env.DB.prepare("INSERT OR REPLACE INTO yz_meta (k, v) VALUES ('seed_v', '1')").run();
  } finally {
    await env.DB.prepare("DELETE FROM yz_meta WHERE k = 'seed_lock' AND v = ?1").bind(lockVal).run();
  }
}

async function seedBody(env, now) {
  const runs = [];
  const ins = (sql, ...args) => runs.push(env.DB.prepare(sql.replace(/^INSERT INTO /, "INSERT OR IGNORE INTO ")).bind(...args));
  const d = REAL_DAY, h = HOUR;
  // 驿壁
  const guestLines = ["路过讨了碗茶，在墙上留个记号。", "行色匆匆，借宝地歇一夜。", "听驿丞说了段古，记在这里，改日再来。", "此处风物极好，下回还来。"];
  for (let i = 0; i < 24; i++) {
    const s = STATIONS[i];
    ins("INSERT INTO yz_walls (email, alias, station, text, at) VALUES ('seed', ?1, ?2, ?3, ?4)", s.resident, i, s.brief + "。", now - (2 + (i % 4)) * d);
    const prev = STATIONS[(i + 23) % 24];
    ins("INSERT INTO yz_walls (email, alias, station, text, at) VALUES ('seed', ?1, ?2, ?3, ?4)", prev.resident, i,
      i % 4 === 0 ? `自${prev.jie}驿走了一日到这儿，腿还酸着。${s.name}风物极好。` : guestLines[i % guestLines.length], now - (1 + (i % 3)) * d);
  }
  ins("INSERT INTO yz_walls (email, alias, station, text, at) VALUES ('seed', '总驿丞', 24, '云京总驿，二十四驿的路都从这里分开。来往客人，先喝口热茶再赶路。', ?1)", now - 3 * d);
  // 失物处
  const lost = [
    { station: 3, fromAlias: "柳烟客", fromStation: 0, toAlias: "玄鸟客", toStation: 3, daysAgo: 4, title: "", body: "玄鸟客如晤：渡口新柳已可编筐，附上一小包春茶，托信使带去。谷雨前若得闲，来柳眼渡吃茶。" },
    { station: 9, fromAlias: "苦菜翁", fromStation: 7, toAlias: "荷风客", toStation: 9, daysAgo: 5, title: "", body: "荷风客：麦子扬花，陂上风暖。你上回说的新藕，我已埋在窖里，等夏至过了给你送去。" },
    { station: 15, fromAlias: "蒹葭客", fromStation: 14, toAlias: "桂影客", toStation: 15, daysAgo: 4, title: "", body: "桂影客：渚边清露收了半盏，想着你爱煮茶，托人捎去。秋风起，记得加衣。" },
    { station: 21, fromAlias: "腌菜翁", fromStation: 19, toAlias: "数九客", toStation: 21, daysAgo: 6, title: "", body: "数九客：新腌的菜正好开坛，萝卜脆得很。冬至夜若嫌饺子腻，来坊里挟一筷子。" },
    { station: 24, fromAlias: "听雨生", fromStation: 1, toAlias: "总驿丞", toStation: 24, daysAgo: 3, title: "", body: "驿丞台鉴：雨水前后渡口烟雨不断，托寄的一包新茶尚在途中，若延误，还望海涵。" }
  ];
  lost.forEach(sl => {
    const lostAt = now - sl.daysAgo * d;
    ins("INSERT INTO yz_lost (letter_id, from_email, from_alias, from_station, to_email, to_alias, to_station, body, title, theme, lost_at, pickable_at, station, stamp_denom) VALUES (0, NULL, ?1, ?2, NULL, ?3, ?4, ?5, ?6, '', ?7, ?8, ?9, 2)",
      sl.fromAlias, sl.fromStation, sl.toAlias, sl.toStation, sl.body, sl.title, lostAt, lostAt + 3 * d, sl.station);
  });
  // 驿书架
  const shelf = [
    { theme: "山中来信", title: "日子慢一些，也没什么不好", alias: "围炉客", station: 20, at: now - 5 * h, body: "冬日午后，煮一壶茶，窗外的风吹过竹梢。忽然觉得，日子慢一些也没什么不好。\n山里没有大事，炉火续上，雪落下来，就是一天。" },
    { theme: "四时来信", title: "你那里，下雪了吗？", alias: "探梅客", station: 22, at: now - 1 * d, body: "有没有人也在记录今年冬天的第一场雪？想看看不同地方的冬日风物。\n我这儿腊梅开了，雪压着枝，香得很。" },
    { theme: "读书札记", title: "书页间的一缕风", alias: "晒书客", station: 10, at: now - 2 * d, body: "读到一句：草木有本心，何求美人折。想起院子里那株无人问津的梅。\n好书不必读完，有一句落在心里，便算遇见了。" },
    { theme: "闲谈杂记", title: "围炉夜话，说点什么好", alias: "数九客", station: 21, at: now - 3 * d, body: "数九第一天，在台上画了一瓣消寒梅。夜里围炉，忽然想问问路过的人：你今年最想记住的一件小事是什么？" },
    { theme: "四时来信", title: "莲叶上的那场雨", alias: "荷风客", station: 9, at: now - 6 * d, body: "夏天已经走远了，可我还记得荷风渡的那场急雨。雨点打在莲叶上，一颗一颗滚进水里。\n把旧事写下来，好像又凉快了一阵。" }
  ];
  shelf.forEach(s => ins("INSERT INTO yz_shelf (email, alias, station, title, theme, body, at) VALUES ('seed', ?1, ?2, ?3, ?4, ?5, ?6)", s.alias, s.station, s.title, s.theme, s.body, s.at));
  // 驿亭
  const notes = [
    { sign: "留笺", alias: "柳烟客", station: 0, at: now - 1.1 * h, text: "今日翻旧书，读到一句：晚来天欲雪，能饮一杯无。雪还没下，茶已经续了三回。" },
    { sign: "投宿", alias: "围炉客", station: 20, at: now - 3.5 * h, text: "大雪封路，在围炉轩借住一宿。炉火很旺，像小时候外婆家的堂屋。" },
    { sign: "过客", alias: "荷风客", station: 9, at: now - 26 * h, text: "路过荷风渡，讨了一碗凉面。蝉声把午后拉得很长，舍不得走，到底还是走了。" },
    { sign: "留笺", alias: "玄鸟客", station: 3, at: now - 30 * h, text: "读到「燕子来时新社，梨花落后清明」，才想起台檐下的燕子，春天会回来。" },
    { sign: "留笺", alias: "数九客", station: 21, at: now - 2 * d, text: "数九第一天，在台上画了第一瓣消寒梅。一天一瓣，慢慢过。" },
    { sign: "过客", alias: "闻雷子", station: 2, at: now - 3 * d, text: "昨夜听见第一声雷，今早坡上的桃花就开了。春天从来不打招呼。" },
    { sign: "留笺", alias: "桂影客", station: 15, at: now - 4 * d, text: "桂子落了一地，扫也不是，不扫也不是。只好坐着闻香。" },
    { sign: "投宿", alias: "总驿丞", station: 24, at: now - 5 * d, text: "山路有雪，来往客人慢些走。驿里炭火添足了，茶一直温着。" }
  ];
  notes.forEach(n => ins("INSERT INTO yz_notes (email, alias, station, sign, text, at) VALUES ('seed', ?1, ?2, ?3, ?4, ?5)", n.alias, n.station, n.sign, n.text, n.at));
  // 茶棚
  const tea = [
    { shed: 0, title: "最近有什么让你开心的小事？", alias: "松风客", station: 24, at: now - 3 * h, body: "不必是什么大事。一顿好吃的饭、一段舒服的散步，都可以说说。", replies: [
      { alias: "围炉客", station: 20, at: now - 2 * h, text: "昨夜的雪落在窗纸上，沙沙的，像有人轻轻敲门。" },
      { alias: "探梅客", station: 22, at: now - 1 * h, text: "腊梅开了第一朵，摘了一枝插在案头，满屋都是香的。" }] },
    { shed: 0, title: "冬天早起，你最先看见什么？", alias: "拾薪人", station: 0, at: now - 28 * h, body: "天冷，天亮得晚。想问问大家，早起第一眼看见的是什么。", replies: [
      { alias: "柳烟客", station: 0, at: now - 24 * h, text: "先看见窗纸发白，再听见渡口的冰裂了一声。" }] },
    { shed: 1, title: "最近读完的一本书", alias: "纸舟客", station: 10, at: now - 2 * d, body: "不妨推荐一本你愿意再读一遍的书，也说说喜欢它的理由。", replies: [
      { alias: "晒书客", station: 10, at: now - 1.6 * d, text: "《陶庵梦忆》。读得慢，一页能坐半个下午。" },
      { alias: "玄鸟客", station: 3, at: now - 1.2 * d, text: "重读了《诗经》里的豳风，忽然懂了「七月流火」是什么意思。" },
      { alias: "数九客", station: 21, at: now - 1 * d, text: "《岁时记》一类的小书，翻到哪页算哪页。" }] },
    { shed: 2, title: "冬至夜，你那里吃什么？", alias: "数九客", station: 21, at: now - 4 * d, body: "北边吃饺子，南边吃汤圆。数九第一天，想听听各地的吃法。", replies: [
      { alias: "腌菜翁", station: 19, at: now - 3.6 * d, text: "饺子就新腌的萝卜，脆生生的。" },
      { alias: "荷风客", station: 9, at: now - 3.2 * d, text: "我们这儿吃汤圆，芝麻馅的，一碗八个。" },
      { alias: "柳烟客", station: 0, at: now - 3 * d, text: "冬至面一碗，多卧一个蛋。" }] },
    { shed: 2, title: "腌菜、腊味、糍粑，冬天的味道", alias: "腌菜翁", station: 19, at: now - 2.5 * d, body: "小雪腌菜，大雪腌肉。你家里冬天必做的一样吃食是什么？", replies: [
      { alias: "围炉客", station: 20, at: now - 2 * d, text: "大雪那天腌了肉，挂在檐下，一天看三回。" }] },
    { shed: 3, title: "你家里还在用的老物件是什么？", alias: "百工匠", station: 24, at: now - 3 * d, body: "不一定是值钱的，用得顺手、舍不得换的就好。", replies: [
      { alias: "纸鸢客", station: 4, at: now - 2.5 * d, text: "一把竹骨油纸伞，是我爷爷留下的，下雨天还撑着。" },
      { alias: "菊华客", station: 16, at: now - 2.2 * d, text: "一只粗陶茶壶，壶嘴磕了个口，泡茶反倒更香。" },
      { alias: "桂影客", station: 15, at: now - 1.9 * d, text: "一台老式脚踏缝纫机，现在用来缝书袋。" }] },
    { shed: 4, title: "你心里最想再去一次的地方", alias: "远山客", station: 14, at: now - 5 * d, body: "可以是一座山、一条老街，也可以只是某个有风的午后。", replies: [
      { alias: "放灯客", station: 13, at: now - 4.5 * d, text: "秋天放河灯的那片原野，天黑之后，水面上全是灯。" },
      { alias: "纸鸢客", station: 4, at: now - 4 * d, text: "秋日坪上风大，躺在草里看一天云。" }] }
  ];
  let topicIdx = 0;
  for (const t of tea) {
    // 用固定 id 段，回信一次写进 batch 后再补 replies（D1 batch 内 last_insert_rowid 不跨语句，这里用子查询）
    ins("INSERT INTO yz_tea (id, email, alias, station, shed, title, body, at) VALUES (?1, 'seed', ?2, ?3, ?4, ?5, ?6, ?7)", 1000 + topicIdx, t.alias, t.station, t.shed, t.title, t.body, t.at);
    t.replies.forEach((r, ri) => ins("INSERT INTO yz_tea_replies (topic_id, email, alias, station, text, at) VALUES (?1, 'seed', ?2, ?3, ?4, ?5)", 1000 + topicIdx, r.alias, r.station, r.text, r.at));
    topicIdx++;
  }
  await env.DB.batch(runs);
}

/* ============ 时间推进（懒结算，不用定时任务） ============ */
async function settleAll(env, now) {
  const D = dayMs(env);
  // 1) 在途丢信（SQL 直接筛到点行）
  const cand = await env.DB.prepare("SELECT * FROM yz_letters WHERE state = 'transit' AND lost_hop IS NOT NULL AND sent_at + lost_hop * ?1 <= ?2").bind(D, now).all();
  for (const r of cand.results || []) {
    const lostAt = r.sent_at + r.lost_hop * D;
    if (now < lostAt) continue;
    const path = JSON.parse(r.path || "[]");
    const lostStation = path.length ? path[Math.min(r.lost_hop - 1, path.length - 1)] : r.from_station;
    const revealAt = r.sent_at + r.hops * D + D;
    const upd = await env.DB.prepare("UPDATE yz_letters SET state = 'lost', lost_at = ?1, lost_station = ?2, reveal_at = ?3 WHERE id = ?4 AND state = 'transit'")
      .bind(lostAt, lostStation, revealAt, r.id).run();
    if (!upd.meta || !upd.meta.changes) continue;
    const stamp = (JSON.parse(r.stamp_denoms || "[]")[0]) || 1;
    await env.DB.prepare("INSERT INTO yz_lost (letter_id, from_email, from_alias, from_station, to_email, to_alias, to_station, body, title, theme, lost_at, pickable_at, station, stamp_denom, extra, extra_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)")
      .bind(r.id, r.from_email, r.from_alias, r.from_station, r.to_email, r.to_alias, r.to_station, r.body, r.title || "", r.theme || "", lostAt, lostAt + 3 * D, lostStation, stamp, r.extra || "", r.extra_by || "").run();
  }
  // 2) 到站（SQL 直接筛到点行）
  const trans = await env.DB.prepare("SELECT * FROM yz_letters WHERE state = 'transit' AND sent_at + hops * ?1 <= ?2").bind(D, now).all();
  for (const r of trans.results || []) {
    const arriveAt = r.sent_at + r.hops * D;
    if (now < arriveAt) continue;
    const upd = await env.DB.prepare("UPDATE yz_letters SET state = 'delivered', delivered_at = ?1 WHERE id = ?2 AND state = 'transit'").bind(arriveAt, r.id).run();
    if (!upd.meta || !upd.meta.changes) continue;
    if (r.to_npc === 1 && r.is_reply === 0 && r.from_email) {
      await scheduleNpcReply(env, r, arriveAt, D);
      await env.DB.prepare("UPDATE yz_letters SET reply_done = 1 WHERE id = ?1").bind(r.id).run();
    }
  }
  // 3) 拾起的信送达
  await env.DB.prepare("UPDATE yz_picked SET done = 1 WHERE done = 0 AND arrive_at <= ?1").bind(now).run();
}

async function scheduleNpcReply(env, letter, at, D) {
  const sender = await env.DB.prepare("SELECT alias, station FROM yz_players WHERE email = ?1").bind(letter.from_email).first();
  if (!sender || !sender.alias) return;
  const brief = stBrief(letter.to_station), jie = stJie(letter.to_station), name = stName(letter.to_station);
  const pool = [
    `来信收悉。此间${brief}，读你的字时正煎着一壶茶，权当对面闲谈。君若有闲，下回再多写些你那边风物。`,
    `展信如晤。${jie}时节的${name}，${brief.split("，")[0]}。你说的那几句话，我读了两遍，已收在案头。`,
    `得君手书，甚好。我这儿一切如常，${brief}。信路虽远，来来往往，总有人惦记。`
  ];
  let body = pool[hash32(letter.id * 13 + 7) % pool.length];
  if (letter.extra) body = `途中多承那位${letter.extra_by || "过客"}续了一笔：「${letter.extra}」。读来格外有趣，多谢费心。\n` + body;
  const hops = hopsOf(letter.to_station, sender.station);
  const path = pathBetween(letter.to_station, sender.station);
  await env.DB.prepare("INSERT INTO yz_letters (from_email, from_alias, from_station, to_email, to_alias, to_station, to_npc, is_reply, title, theme, body, postage, stamp_denoms, sent_at, hops, path, state, reply_done) VALUES (NULL, ?1, ?2, ?3, ?4, ?5, 0, 1, '', '', ?6, ?7, '[2]', ?8, ?9, ?10, 'transit', 1)")
    .bind(letter.to_alias, letter.to_station, letter.from_email, sender.alias, sender.station, body, hops, at, hops, JSON.stringify(path)).run();
}

/* ============ 读取：拼出前端要的 state ============ */
async function buildState(env, email, now, opts) {
  const D = dayMs(env);
  const me = email || "";
  const profileRow = me ? await env.DB.prepare("SELECT * FROM yz_players WHERE email = ?1").bind(me).first() : null;
  if (profileRow) await env.DB.prepare("UPDATE yz_players SET last_seen = ?1 WHERE email = ?2").bind(now, me).run();
  let farm = { linked: false };
  let profile = null;
  if (profileRow) {
    const stamps = safeJson(profileRow.stamps, { "1": 0, "2": 0, "4": 0, "8": 0 });
    KS.forEach(k => { if (typeof stamps[k] !== "number") stamps[k] = 0; });
    const today = dayKey(now);
    profile = {
      email: profileRow.email,
      alias: profileRow.alias || null,
      station: profileRow.station === null || profileRow.station === undefined ? null : profileRow.station,
      coins: profileRow.coins || 0,
      stamps,
      joinedAt: profileRow.joined_at || null,
      visited: safeJson(profileRow.visited, []),
      soldToday: profileRow.sold_day === today ? (profileRow.sold_count || 0) : 0,
      doorplate: profileRow.doorplate && hasCatalogName(DOORPLATE_CATALOG, profileRow.doorplate) ? profileRow.doorplate : ""
    };
    try { const owned = await ownedAssets(env, profileRow.email); profile.props = owned.props; profile.papers = owned.papers; }
    catch (e) { console.error("profile assets read error", e && e.message); profile.props = {}; profile.papers = []; }
    farm = await farmSummary(env, me);
  }

  const notesRes = await env.DB.prepare("SELECT id, email, alias, station, sign, text, at FROM yz_notes WHERE status = 'ok' ORDER BY at DESC LIMIT 120").all();
  const shelfRes = await env.DB.prepare("SELECT id, email, alias, station, title, theme, body, at FROM yz_shelf WHERE status = 'ok' ORDER BY at DESC LIMIT 120").all();
  const teaRes = await env.DB.prepare("SELECT id, email, alias, station, shed, title, body, at FROM yz_tea WHERE status = 'ok' ORDER BY at DESC LIMIT 80").all();
  const teaIds = (teaRes.results || []).map(t => t.id);
  let repResults = [];
  if (teaIds.length) {
    const ph = teaIds.map((_, i) => "?" + (i + 1)).join(",");
    const repRes = await env.DB.prepare(
      "SELECT id, topic_id, email, alias, station, text, at FROM (" +
      "SELECT r.id AS id, r.topic_id AS topic_id, r.email AS email, r.alias AS alias, r.station AS station, r.text AS text, r.at AS at, " +
      "ROW_NUMBER() OVER (PARTITION BY r.topic_id ORDER BY r.at DESC, r.id DESC) AS rn FROM yz_tea_replies r " +
      "WHERE r.status = 'ok' AND r.topic_id IN (" + ph + ")) WHERE rn <= 60 ORDER BY at ASC, id ASC"
    ).bind(...teaIds).all();
    repResults = repRes.results || [];
  }
  const wallRes = await env.DB.prepare(
    "SELECT id, email, alias, station, text, at FROM (" +
    "SELECT id, email, alias, station, text, at, ROW_NUMBER() OVER (PARTITION BY station ORDER BY at DESC, id DESC) AS rn " +
    "FROM yz_walls WHERE status = 'ok') WHERE rn <= 30 ORDER BY at DESC, id DESC"
  ).all();
  const lostRes = await env.DB.prepare(
    "SELECT id, from_email, from_alias, from_station, to_alias, to_station, lost_at, pickable_at, station, stamp_denom, title, theme FROM (" +
    "SELECT id, from_email, from_alias, from_station, to_alias, to_station, lost_at, pickable_at, station, stamp_denom, title, theme, " +
    "ROW_NUMBER() OVER (PARTITION BY station ORDER BY lost_at DESC, id DESC) AS rn FROM yz_lost" +
    ") WHERE rn <= 15 ORDER BY lost_at DESC, id DESC"
  ).all();

  const notes = (notesRes.results || []).map(r => ({ id: r.id, sign: r.sign, text: r.text, alias: r.alias, station: r.station, at: r.at, mine: !!me && r.email === me }));
  const shelf = (shelfRes.results || []).map(r => ({ id: r.id, title: r.title, theme: r.theme, body: r.body, alias: r.alias, station: r.station, at: r.at, mine: !!me && r.email === me }));
  const replyMap = {};
  repResults.forEach(r => { (replyMap[r.topic_id] = replyMap[r.topic_id] || []).push({ id: r.id, alias: r.alias, station: r.station, at: r.at, text: r.text, mine: !!me && r.email === me }); });
  const tea = (teaRes.results || []).map(r => ({ id: r.id, shed: r.shed, title: r.title, body: r.body, alias: r.alias, station: r.station, at: r.at, mine: !!me && r.email === me, replies: replyMap[r.id] || [] }));
  const walls = {};
  (wallRes.results || []).forEach(r => { (walls[r.station] = walls[r.station] || []).push({ id: r.id, alias: r.alias, station: r.station, text: r.text, at: r.at, mine: !!me && r.email === me }); });
  const lost = (lostRes.results || []).map(r => ({ id: r.id, fromAlias: r.from_alias, fromStation: r.from_station, toAlias: r.to_alias, toStation: r.to_station, lostAt: r.lost_at, pickableAt: r.pickable_at, station: r.station, stampDenom: r.stamp_denom, title: r.title || "", theme: r.theme || "", fromSelf: !!me && r.from_email === me }));

  let letters = [], picked = [], journal = [];
  if (me) {
    const lRes = await env.DB.prepare("SELECT * FROM yz_letters WHERE (from_email = ?1 OR to_email = ?1) AND state <> 'rescued' ORDER BY id DESC LIMIT 300").bind(me).all();
    letters = (lRes.results || []).map(r => {
      const path = safeJson(r.path, []);
      const isIn = r.to_email === me;
      const sealed = isIn && r.state !== "delivered";
      const arriveAt = r.sent_at + r.hops * D;
      const o = {
        id: r.id, dir: isIn ? "in" : "out",
        fromAlias: r.from_alias, fromStation: r.from_station, toAlias: r.to_alias, toStation: r.to_station,
        title: sealed ? "" : (r.title || ""), theme: r.theme || "", body: sealed ? "" : r.body,
        postage: r.postage, stampDenoms: safeJson(r.stamp_denoms, []),
        sentAt: r.sent_at, arriveAt, hops: r.hops, path, state: r.state, read: !!r.read_at,
        extra: sealed ? "" : (r.extra || ""), extraBy: sealed ? "" : (r.extra_by || ""),
        gift: sealed ? null : (r.gift ? safeJson(r.gift, null) : null),
        giftState: r.gift_state || "",
        paper: r.paper || ""
      };
      if (r.state === "lost" || r.state === "burned" || r.state === "rescued") { o.lostAt = r.lost_at; o.lostStation = r.lost_station; o.revealAt = r.reveal_at || (arriveAt + D); }
      return o;
    });
    const pRes = await env.DB.prepare("SELECT * FROM yz_picked WHERE email = ?1 ORDER BY picked_at DESC LIMIT 60").bind(me).all();
    picked = (pRes.results || []).map(r => ({ id: r.id, mode: r.mode, extra: r.extra || "", fromAlias: r.from_alias, fromStation: r.from_station, toAlias: r.to_alias, toStation: r.to_station, pickedAt: r.picked_at, arriveAt: r.arrive_at, done: !!r.done }));
    const jRes = await env.DB.prepare("SELECT id, text, at FROM yz_journal WHERE email = ?1 ORDER BY at DESC LIMIT 100").bind(me).all();
    journal = (jRes.results || []).map(r => ({ id: r.id, text: r.text, at: r.at }));
  }

  let seals = [];
  if (me) {
    try { const sRes = await env.DB.prepare("SELECT term, via, at FROM yz_seals WHERE email = ?1").bind(me).all(); seals = sRes.results || []; }
    catch (e) { console.error("seals read error", e && e.message); seals = []; }
  }
  let achievements = [], awarded = [], achMetrics = {};
  if (me) {
    try {
      const synced = await syncAchievements(env, me, now, seals, profile ? profile.visited : []);
      awarded = synced.awarded; achMetrics = synced.metrics;
      const aRes = await env.DB.prepare("SELECT ach_id FROM yz_achievements WHERE email = ?1").bind(me).all();
      achievements = (aRes.results || []).map(r => r.ach_id);
      /* 成就可能当场发放门牌装扮，须在 ownedAssets 之后刷新一次，免得当次响应里门牌仍显示未解锁 */
      if (profile && awarded.length) {
        try { const owned = await ownedAssets(env, me); profile.props = owned.props; profile.papers = owned.papers; }
        catch (e) { console.error("profile assets refresh error", e && e.message); }
      }
    } catch (e) { console.error("achievements sync error", e && e.message); }
  }
  /* 各驿驻驿旅人门牌：只给别号与装扮，不给邮箱；按落户先后排 */
  const residents = {};
  try {
    const dpRes = await env.DB.prepare(
      "SELECT alias, station, doorplate, joined_at FROM yz_players " +
      "WHERE alias IS NOT NULL AND alias <> '' AND station IS NOT NULL ORDER BY joined_at ASC, alias ASC"
    ).all();
    for (const r of (dpRes.results || [])) {
      const st = Number(r.station);
      if (!(Number.isInteger(st) && st >= 0 && st <= 24)) continue;
      (residents[st] = residents[st] || []).push({
        alias: r.alias,
        doorplate: r.doorplate && hasCatalogName(DOORPLATE_CATALOG, r.doorplate) ? r.doorplate : "",
        joinedAt: r.joined_at || 0
      });
    }
  } catch (e) { console.error("doorplate residents read error", e && e.message); }
  const out = {
    now, daySeconds: D / 1000, mode: "cloud",
    profile, notes, shelf, tea, walls, lost, letters, picked, journal, farm, seals, achievements, achMetrics, residents
  };
  if (opts && opts.withAwarded) out.awarded = awarded;
  return out;
}
function safeJson(s, fallback) { try { const v = JSON.parse(s); return v == null ? fallback : v; } catch { return fallback; } }

async function farmSummary(env, email) {
  try {
    const row = await env.DB.prepare("SELECT data FROM gyj_saves WHERE email = ?1").bind(email).first();
    if (!row || !row.data) return { linked: false };
    const d = JSON.parse(row.data);
    if (!d || typeof d !== "object") return { linked: false };
    const met = d.met || {};
    const cropIds = Object.keys(met.crops || {});
    const dishesMet = Object.keys(met.dishes || {});
    const terms = Object.keys(met.terms || {});
    const hous = Object.keys(met.hous || {});
    const harvested = {};
    (Array.isArray(d.log) ? d.log : []).forEach(e => { if (e && e.k === "harvest" && e.id) harvested[e.id] = (harvested[e.id] || 0) + (Number(e.n) || 1); });
    const harvest = Object.entries(harvested).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, n]) => ({ name: CROP_NAMES[id] || id, n }));
    const notesCount = Object.keys(d.notes || {}).length;
    const plots = Array.isArray(d.plots) ? d.plots : [];
    const planted = plots.map(p => p && p.seed).filter(Boolean).map(id => CROP_NAMES[id] || id);
    const market = [];
    const wh = (d.warehouse && typeof d.warehouse === "object") ? d.warehouse : {};
    Object.keys(wh).forEach(id => {
      const n = Math.floor(Number(wh[id]) || 0);
      if (n > 0 && hasCatalogName(CROP_NAMES, id)) market.push({ kind: "crop", id, name: CROP_NAMES[id], n, gain: cropGain(id) });
    });
    const ds = (d.dishes && typeof d.dishes === "object") ? d.dishes : {};
    Object.keys(ds).forEach(id => {
      const n = Math.floor(Number(ds[id]) || 0);
      if (n > 0 && hasCatalogName(DISH_NAMES, id)) market.push({ kind: "dish", id, name: DISH_NAMES[id], n, gain: 6 });
    });
    market.sort((a, b) => b.gain - a.gain || b.n - a.n || String(a.name).localeCompare(String(b.name), "zh"));
    return {
      linked: true,
      crops: cropIds.slice(0, 6).map(id => CROP_NAMES[id] || id),
      cropsCount: cropIds.length, dishesCount: dishesMet.length, termsCount: terms.length, housCount: hous.length,
      harvest, notesCount, planted: planted.slice(0, 5), market
    };
  } catch (e) { return { linked: false }; }
}

/* ============ 写操作 ============ */
function joined(auth) { if (!auth.player.alias || auth.player.station === null || auth.player.station === undefined) fail("先取个别号、择一驿落户"); return auth.player; }

/* 原子占当日名额（并发不破日限）；业务失败时补偿退回本次名额 */
async function consumeDailyQuota(env, owner, kind, limit, now, msg, onOk) {
  const day = dayKey(now);
  const r = await env.DB.prepare(
    "INSERT INTO yz_daily_limits (owner, kind, day, count) VALUES (?1, ?2, ?3, 1) " +
    "ON CONFLICT(owner, kind, day) DO UPDATE SET count = count + 1 WHERE yz_daily_limits.count < ?4"
  ).bind(owner, kind, day, limit).run();
  if (!r.meta || r.meta.changes !== 1) fail(msg);
  try {
    return await onOk();
  } catch (e) {
    try {
      await env.DB.prepare("UPDATE yz_daily_limits SET count = CASE WHEN count > 0 THEN count - 1 ELSE 0 END WHERE owner = ?1 AND kind = ?2 AND day = ?3")
        .bind(owner, kind, day).run();
    } catch (e2) { console.error("quota refund error", kind, e2 && e2.message); }
    throw e;
  }
}

/* 失物认领名额：同一封信本人重复拆看不重复占名额；新认领原子限制每日最多 2 封 */
async function ensurePickClaim(env, email, lostId, now) {
  const own = await env.DB.prepare("SELECT lost_id FROM yz_pick_claims WHERE email = ?1 AND lost_id = ?2").bind(email, lostId).first();
  if (own) return;
  const ins = await env.DB.prepare(
    "INSERT OR IGNORE INTO yz_pick_claims(email,lost_id,day,created_at) SELECT ?1,?2,?3,?4 " +
    "WHERE (SELECT COUNT(*) FROM yz_pick_claims WHERE email=?1 AND day=?3) < 2"
  ).bind(email, lostId, dayKey(now), now).run();
  if (!ins.meta || ins.meta.changes !== 1) {
    /* 并发下同一封信可能刚由本人的另一请求占好名额，复查一次 */
    const again = await env.DB.prepare("SELECT lost_id FROM yz_pick_claims WHERE email = ?1 AND lost_id = ?2").bind(email, lostId).first();
    if (!again) fail("今日已拾两封，明日再来");
  }
}

const MUTATIONS = {
  async join(env, auth, body, now) {
    const p = auth.player;
    if (p.alias) fail("已经落户了");
    const alias = oneLine(body.alias, 12);
    const station = Number(body.station);
    if (!ALIAS_RE.test(alias)) fail("别号取 2–8 个字：汉字、字母或数字");
    if (!(Number.isInteger(station) && station >= 0 && station <= 24)) fail("请选一驿落户");
    if (badText(alias)) fail("这个别号不太合适，换一个吧");
    try {
      const upd = await env.DB.prepare("UPDATE yz_players SET alias = ?1, station = ?2, joined_at = ?3, visited = ?4 WHERE email = ?5 AND (alias IS NULL OR alias = '')")
        .bind(alias, station, now, JSON.stringify([station]), auth.email).run();
      if (!upd.meta || upd.meta.changes !== 1) fail("已经落户了");
    } catch (e) {
      if (e && e.user) throw e;
      fail("此驿已有同名，换个别号吧");
    }
    // 两封见面信（只在本次落户更新成功后发一次）
    const D = dayMs(env);
    const welcomes = [
      { fs: 24, fa: "总驿丞", body: "新客落户，老朽代归云洲二十四驿问一声好。\n这里的信，一日走一驿，最远不过八日。路上若有闪失，信会落到失物处，等有缘人拾起。\n不急，慢慢来。", stamps: "[2]" },
      { fs: 3, fa: "玄鸟客", body: "听说驿路新来了一位邻居，不知高姓雅号，先寄一笺问好。\n春分台上纸鸢正等着风，改日若能通信，也算一桩缘法。", stamps: "[4]" }
    ];
    const stmts = welcomes.map(w => {
      const hops = hopsOf(w.fs, station);
      const path = pathBetween(w.fs, station);
      const sentAt = now - (hops + 1) * D;
      return env.DB.prepare("INSERT INTO yz_letters (from_email, from_alias, from_station, to_email, to_alias, to_station, to_npc, is_reply, title, theme, body, postage, stamp_denoms, sent_at, hops, path, state, reply_done) VALUES (NULL, ?1, ?2, ?3, ?4, ?5, 0, 1, '', '', ?6, ?7, ?8, ?9, ?10, ?11, 'transit', 1)")
        .bind(w.fa, w.fs, auth.email, alias, station, w.body, hops, w.stamps, sentAt, hops, JSON.stringify(path));
    });
    await env.DB.batch(stmts);
  },

  async post_note(env, auth, body, now) {
    const p = joined(auth);
    const text = oneLine(body.text, 61);
    const sign = SIGNS.includes(body.sign) ? body.sign : "留笺";
    if (!text) fail("先写一两句");
    if (text.length > 60) fail("驿笺限 60 字");
    if (badText(text)) fail("这里有不合驿规的字眼，换个说法吧");
    await consumeDailyQuota(env, auth.email, "note", 3, now, "今日驿笺已留了三张，明日再来", () =>
      env.DB.prepare("INSERT INTO yz_notes (email, alias, station, sign, text, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(auth.email, p.alias, p.station, sign, text, now).run()
    );
  },

  async delete_note(env, auth, body) {
    await env.DB.prepare("DELETE FROM yz_notes WHERE id = ?1 AND email = ?2").bind(Number(body.id), auth.email).run();
  },

  async publish_shelf(env, auth, body, now) {
    const p = joined(auth);
    const title = oneLine(body.title, 21);
    const text = cleanStr(body.body, 301);
    const theme = THEMES.includes(body.theme) ? body.theme : THEMES[0];
    if (!title) fail("先给这段文字起个题目");
    if (title.length > 20) fail("题目限 20 字");
    if (!text) fail("正文还空着");
    if (text.length > 300) fail("一笺限 300 字");
    if (badText(title, text)) fail("信里不留外链、联系方式与不合驿规的字眼");
    await consumeDailyQuota(env, auth.email, "shelf", 3, now, "今日驿书已贴了三封，明日再来", () =>
      env.DB.prepare("INSERT INTO yz_shelf (email, alias, station, title, theme, body, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
        .bind(auth.email, p.alias, p.station, title, theme, text, now).run()
    );
  },

  async delete_shelf(env, auth, body) {
    await env.DB.prepare("DELETE FROM yz_shelf WHERE id = ?1 AND email = ?2").bind(Number(body.id), auth.email).run();
  },

  async send_letter(env, auth, body, now) {
    const p = joined(auth);
    const title = oneLine(body.title, 21);
    const text = cleanStr(body.body, 301);
    const theme = THEMES.includes(body.theme) ? body.theme : THEMES[0];
    if (!text) fail("信纸还空着，先写几句");
    if (text.length > 300) fail("一笺限 300 字");
    if (title.length > 20) fail("题目限 20 字");
    if (badText(title, text)) fail("信里不留外链、联系方式与不合驿规的字眼");
    const toStation = Number(body.toStation);
    if (!(Number.isInteger(toStation) && toStation >= 0 && toStation <= 24)) fail("还没选投往哪一驿");

    const giftIn = body.gift && typeof body.gift === "object" ? body.gift : null;
    let reqGiftKind = "", reqGiftId = "";
    if (giftIn && (giftIn.kind !== undefined || giftIn.id !== undefined)) {
      if (giftIn.kind !== "crop" && giftIn.kind !== "dish") fail("这种心意不能随信寄");
      reqGiftKind = giftIn.kind;
      reqGiftId = String(giftIn.id || "");
      if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(reqGiftId)) fail("没有这件物产");
      if (reqGiftKind === "crop" && !hasCatalogName(CROP_NAMES, reqGiftId)) fail("没有这件作物");
      if (reqGiftKind === "dish" && !hasCatalogName(DISH_NAMES, reqGiftId)) fail("没有这道吃食");
    }

    const hops = hopsOf(p.station, toStation);
    const path = pathBetween(p.station, toStation);
    const pick = pickStamps(safeJson(p.stamps, {}), hops);
    if (!pick) fail("邮票不够，去行囊里的邮册补票");
    const stampDenoms = pick.used;
    const used = { "1": 0, "2": 0, "4": 0, "8": 0 };
    stampDenoms.forEach(d => { used[String(d)]++; });

    // 收信人：回信指定，或同驿/所选驿的有缘人
    let toEmail = null, toAlias = "", toNpc = 1;
    const replyAlias = body.replyAlias ? oneLine(body.replyAlias, 12) : "";
    if (replyAlias) {
      const real = await env.DB.prepare("SELECT email FROM yz_players WHERE station = ?1 AND alias = ?2 AND joined_at IS NOT NULL").bind(toStation, replyAlias).first();
      if (real && real.email !== auth.email) { toEmail = real.email; toAlias = replyAlias; toNpc = 0; }
      else {
        const npcOk = replyAlias === stResident(toStation) || replyAlias === npcYicheng(toStation);
        if (!npcOk) fail("此驿查无此人，可能已迁居");
        toAlias = replyAlias; toNpc = 1;
      }
    } else {
      // 真人居民优先：近 14 天来过、今天收信最少（一条聚合 SQL 免 N+1）
      const res = await env.DB.prepare(
        "SELECT r.email, r.alias, COUNT(l.id) AS c FROM yz_players r " +
        "LEFT JOIN yz_letters l ON l.to_email = r.email AND l.sent_at >= ?2 " +
        "WHERE r.station = ?1 AND r.alias IS NOT NULL AND r.email <> ?3 AND r.last_seen >= ?4 " +
        "GROUP BY r.email, r.alias"
      ).bind(toStation, dayStart(now), auth.email, now - 14 * REAL_DAY).all();
      const list = res.results || [];
      if (list.length) {
        let best = null, bestCount = 1e9;
        for (const r of list) {
          const n = Number(r.c) || 0;
          if (n < bestCount || (n === bestCount && rnd(2) === 0)) { best = r; bestCount = n; }
        }
        toEmail = best.email; toAlias = best.alias; toNpc = 0;
      } else {
        toNpc = 1;
        if (toStation === 24) toAlias = "总驿丞";
        else toAlias = rnd(10) < 7 ? STATIONS[toStation].resident : STATIONS[toStation].jie + "驿丞";
      }
    }

    // 随信小礼：只寄真人过客；分给 NPC 或查无真人时礼物原样留仓，不加邮资
    let gift = null, giftNotice = "", stockTaken = false;
    if (reqGiftId) {
      if (toNpc || !toEmail) {
        giftNotice = "这一驿暂时没有可托礼的真人过客，心意已原样留在你的仓里。";
      } else {
        if (!(await hasFarmItem(env, auth.email, reqGiftKind, reqGiftId))) {
          fail("归云居仓里已经没有这一样了（未扣邮票）");
        }
        gift = { kind: reqGiftKind, id: reqGiftId, n: 1, name: reqGiftKind === "dish" ? DISH_NAMES[reqGiftId] : CROP_NAMES[reqGiftId] };
      }
    }

    // 丢信：5%；forceLose 仅开发环境可用
    let lostHop = null;
    if (env.YZ_DEV === "1" && body.forceLose) lostHop = 1;
    else if (rnd(100) < 5) lostHop = 1 + rnd(hops);

    // 信纸归属只读预检（放在扣邮票/扣仓之前，查询异常降级为素笺，绝不因查不到纸而阻断寄信）
    let paperVal = "";
    const paperIn = typeof body.paper === "string" ? body.paper.slice(0, 25) : "";
    if (paperIn && hasCatalogName(PAPER_CATALOG, paperIn)) {
      try {
        const ownedP = await ownedAssets(env, auth.email);
        if (ownedP.papers.indexOf(paperIn) >= 0) paperVal = paperIn;
      } catch (e) { console.error("send_letter paper check error", e && e.message); paperVal = ""; }
    }

    // 单条原子扣邮票 + 占当日寄信额度（每日 3 封）
    const today = dayKey(now);
    const stampUpd = await env.DB.prepare(
      "UPDATE yz_players SET stamps = json_set(stamps, " +
      "'$.\"1\"', COALESCE(json_extract(stamps, '$.\"1\"'), 0) - ?1, " +
      "'$.\"2\"', COALESCE(json_extract(stamps, '$.\"2\"'), 0) - ?2, " +
      "'$.\"4\"', COALESCE(json_extract(stamps, '$.\"4\"'), 0) - ?3, " +
      "'$.\"8\"', COALESCE(json_extract(stamps, '$.\"8\"'), 0) - ?4), " +
      "sent_day = ?5, sent_count = CASE WHEN sent_day = ?5 THEN sent_count + 1 ELSE 1 END " +
      "WHERE email = ?6 AND alias IS NOT NULL AND (sent_day <> ?5 OR sent_count < 3) " +
      "AND COALESCE(json_extract(stamps, '$.\"1\"'), 0) >= ?1 " +
      "AND COALESCE(json_extract(stamps, '$.\"2\"'), 0) >= ?2 " +
      "AND COALESCE(json_extract(stamps, '$.\"4\"'), 0) >= ?3 " +
      "AND COALESCE(json_extract(stamps, '$.\"8\"'), 0) >= ?4"
    ).bind(used["1"], used["2"], used["4"], used["8"], today, auth.email).run();
    if (!stampUpd.meta || stampUpd.meta.changes !== 1) {
      const st = await env.DB.prepare("SELECT sent_day, sent_count FROM yz_players WHERE email = ?1").bind(auth.email).first();
      if (st && st.sent_day === today && st.sent_count >= 3) fail("今日已寄三封，明日再来");
      fail("邮票不够，去行囊里的邮册补票");
    }

    if (gift) {
      try { stockTaken = await addFarmItem(env, auth.email, gift.kind, gift.id, -1, now); }
      catch (e) { console.error("gift deduct error", e && e.message); stockTaken = false; }
      if (!stockTaken) {
        await refundSendStamps(env, auth.email, used, today);
        fail("仓里这一样刚好被用掉了，本次未寄出");
      }
    }

    let newLetterId = 0;
    try {
      const insRes = await env.DB.prepare("INSERT INTO yz_letters (from_email, from_alias, from_station, to_email, to_alias, to_station, to_npc, is_reply, title, theme, body, postage, stamp_denoms, sent_at, hops, path, lost_hop, state, gift, gift_state, paper) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, 'transit', ?18, ?19, ?20)")
        .bind(auth.email, p.alias, p.station, toEmail, toAlias, toStation, toNpc, replyAlias ? 1 : 0, title, theme, text, hops, JSON.stringify(stampDenoms), now, hops, JSON.stringify(path), lostHop, gift ? JSON.stringify(gift) : null, gift ? "pending" : "", paperVal).run();
      if (insRes && insRes.meta && insRes.meta.last_row_id) newLetterId = Number(insRes.meta.last_row_id) || 0;
    } catch (e) {
      /* INSERT 失败：若已扣仓先补回仓，再退邮票与当日额度 */
      if (stockTaken) {
        try { await addFarmItem(env, auth.email, gift.kind, gift.id, 1, now); }
        catch (e2) { console.error("gift return stock error", e2 && e2.message); }
      }
      await refundSendStamps(env, auth.email, used, today);
      throw e;
    }
    if (gift) {
      await logLedger(env, auth.email, "gift_out", gift.kind + ":" + gift.id, -1, newLetterId, now);
    }
    await tryAwardSeal(env, auth.email, toStation, "letter", now);
    return { giftSent: !!gift, giftNotice };
  },

  async read_letter(env, auth, body, now) {
    await env.DB.prepare("UPDATE yz_letters SET read_at = COALESCE(read_at, ?1) WHERE id = ?2 AND to_email = ?3 AND state = 'delivered'").bind(now, Number(body.id), auth.email).run();
    try {
      const r = await env.DB.prepare("SELECT from_station, state FROM yz_letters WHERE id = ?1 AND to_email = ?2").bind(Number(body.id), auth.email).first();
      if (r && r.state === "delivered" && Number(r.from_station) >= 0 && Number(r.from_station) <= 23) {
        await tryAwardSeal(env, auth.email, Number(r.from_station), "read", now);
      }
    } catch (e) { console.error("read_letter seal error", e && e.message); }
  },

  async pick_lost(env, auth, body, now) {
    joined(auth);
    const item = await env.DB.prepare("SELECT * FROM yz_lost WHERE id = ?1").bind(Number(body.id)).first();
    if (!item) fail("这封信已被人拾走了");
    if (now < item.pickable_at) fail("封存中，三日后方可拾");
    if (item.from_email === auth.email) fail("自己丢的信，不能自己拾");
    await ensurePickClaim(env, auth.email, item.id, now);
    return {
      item: {
        id: item.id, fromAlias: item.from_alias, fromStation: item.from_station, toAlias: item.to_alias, toStation: item.to_station,
        body: item.body, title: item.title || "", theme: item.theme || "", stampDenom: item.stamp_denom,
        lostAt: item.lost_at, pickableAt: item.pickable_at, station: item.station
      }
    };
  },

  async resolve_pick(env, auth, body, now) {
    const p = joined(auth);
    const D = dayMs(env);
    const id = Number(body.id);
    const mode = ["forward", "deliver", "burn"].includes(body.mode) ? body.mode : "";
    if (!mode) fail("不认识的做法");
    const item = await env.DB.prepare("SELECT * FROM yz_lost WHERE id = ?1").bind(id).first();
    if (!item) fail("这封信已被人拾走了");
    if (now < item.pickable_at) fail("封存中，三日后方可拾");
    if (item.from_email === auth.email) fail("自己丢的信，不能自己拾");
    await ensurePickClaim(env, auth.email, item.id, now);
    let extra = "";
    if (mode === "forward") {
      extra = oneLine(body.extra, 31);
      if (!extra) fail("续一句再送，或选原样送达");
      if (extra.length > 30) fail("续句限 30 字");
      if (badText(extra)) fail("不留外链、联系方式与不合驿规的字眼");
    }
    /* 预检原信仍在 lost 状态再删失物行，避免 batch 内 UPDATE 0 行导致信物两失 */
    if (mode !== "burn" && Number(item.letter_id) > 0) {
      const orig = await env.DB.prepare("SELECT id FROM yz_letters WHERE id = ?1 AND state = 'lost'").bind(item.letter_id).first();
      if (!orig) fail("原信状态已变化，暂不能转寄");
    }
    /* 先原子删 yz_lost 抢占归属，再把后续写操作放进一次事务 batch */
    const del = await env.DB.prepare("DELETE FROM yz_lost WHERE id = ?1").bind(id).run();
    if (!del.meta || !del.meta.changes) fail("这封信已被人拾走了");
    const rem = hopsOf(item.station, item.to_station);
    const arriveAt = now + rem * D;
    const stmts = [];
    stmts.push(env.DB.prepare("INSERT INTO yz_picked (email, lost_id, mode, extra, from_alias, from_station, to_alias, to_station, picked_at, arrive_at, done) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,0)")
      .bind(auth.email, id, mode, extra, item.from_alias, item.from_station, item.to_alias, item.to_station, now, arriveAt));
    if (mode === "burn") {
      if (item.letter_id) stmts.push(env.DB.prepare("UPDATE yz_letters SET state = 'burned' WHERE id = ?1 AND state = 'lost'").bind(item.letter_id));
    } else {
      const finalExtra = extra || item.extra || "";
      const finalExtraBy = extra ? p.alias : (item.extra_by || "");
      stmts.push(env.DB.prepare("UPDATE yz_players SET coins = coins + 1 WHERE email = ?1").bind(auth.email));
      const path = pathBetween(item.station, item.to_station);
      if (Number(item.letter_id) > 0) {
        /* 真人互寄（或有原信行）的丢信：在原 id 上继续走完剩余路程，发件箱轨迹不消失、不重复扣寄信配额 */
        stmts.push(env.DB.prepare(
          "UPDATE yz_letters SET state='transit', lost_hop=NULL, lost_at=NULL, lost_station=NULL, reveal_at=NULL, " +
          "from_station=?1, path=?2, hops=?3, sent_at=?4, postage=?3, extra=?5, extra_by=?6, extra_station=?7 WHERE id=?8 AND state='lost'"
        ).bind(item.station, JSON.stringify(path), rem, now, finalExtra, finalExtraBy, item.station, item.letter_id));
      } else {
        /* 无原信的 NPC 样例信：新起一行在途信，寄件人为 NPC 不占真人配额，is_reply=1 不触发自动回信 */
        const toNpc = item.to_email ? 0 : 1;
        stmts.push(env.DB.prepare("INSERT INTO yz_letters (from_email, from_alias, from_station, to_email, to_alias, to_station, to_npc, is_reply, title, theme, body, postage, stamp_denoms, sent_at, hops, path, state, extra, extra_by, extra_station, reply_done) VALUES (NULL, ?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, 'transit', ?15, ?16, ?17, 1)")
          .bind(item.from_alias, item.from_station, item.to_email, item.to_alias, item.to_station, toNpc, item.title || "", item.theme || "", item.body, rem, JSON.stringify([item.stamp_denom || 1]), now, rem, JSON.stringify(path), finalExtra, finalExtraBy, item.station));
      }
    }
    try {
      await env.DB.batch(stmts);
    } catch (e) {
      /* batch 已回滚；若环境非事务回滚，补偿恢复原 yz_lost 行 */
      try {
        await env.DB.prepare("INSERT OR IGNORE INTO yz_lost (id, letter_id, from_email, from_alias, from_station, to_email, to_alias, to_station, body, title, theme, lost_at, pickable_at, station, stamp_denom, extra, extra_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)")
          .bind(item.id, item.letter_id, item.from_email, item.from_alias, item.from_station, item.to_email, item.to_alias, item.to_station, item.body, item.title, item.theme, item.lost_at, item.pickable_at, item.station, item.stamp_denom, item.extra || "", item.extra_by || "").run();
      } catch (e2) { console.error("restore yz_lost error", e2 && e2.message); }
      throw e;
    }
  },

  async post_wall(env, auth, body, now) {
    const p = joined(auth);
    const station = Number(body.station);
    if (!(Number.isInteger(station) && station >= 0 && station <= 24)) fail("没有这一驿");
    const text = oneLine(body.text, 41);
    if (!text) fail("先写一句");
    if (text.length > 40) fail("题壁限 40 字");
    if (badText(text)) fail("题壁不留外链、联系方式与不合驿规的字眼");
    await consumeDailyQuota(env, auth.email, "wall", 3, now, "今日题壁已三处，明日再来", () =>
      env.DB.prepare("INSERT INTO yz_walls (email, alias, station, text, at) VALUES (?1, ?2, ?3, ?4, ?5)")
        .bind(auth.email, p.alias, station, text, now).run()
    );
    await tryAwardSeal(env, auth.email, station, "wall", now);
  },

  async post_tea(env, auth, body, now) {
    const p = joined(auth);
    const shed = Number(body.shed);
    if (!(Number.isInteger(shed) && shed >= 0 && shed < SHED_COUNT)) fail("先选一处茶棚");
    const title = oneLine(body.title, 25);
    const text = cleanStr(body.body, 151);
    if (!title) fail("先起个题目");
    if (title.length > 24) fail("题目限 24 字");
    if (!text) fail("想聊些什么，写几句");
    if (text.length > 150) fail("闲谈限 150 字");
    if (badText(title, text)) fail("茶棚里不留外链、联系方式与不合驿规的字眼");
    await consumeDailyQuota(env, auth.email, "tea", 2, now, "今日已发起两场闲谈，明日再来", () =>
      env.DB.prepare("INSERT INTO yz_tea (email, alias, station, shed, title, body, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
        .bind(auth.email, p.alias, p.station, shed, title, text, now).run()
    );
  },

  async tea_reply(env, auth, body, now) {
    const p = joined(auth);
    const topicId = Number(body.topicId);
    const topic = await env.DB.prepare("SELECT id FROM yz_tea WHERE id = ?1 AND status = 'ok'").bind(topicId).first();
    if (!topic) fail("这场闲谈已不在了");
    const text = oneLine(body.text, 121);
    if (!text) fail("先写一句");
    if (text.length > 120) fail("回应限 120 字");
    if (badText(text)) fail("茶棚里不留外链、联系方式与不合驿规的字眼");
    await consumeDailyQuota(env, auth.email, "tea_reply", 8, now, "今日回应已八条，明日再来", () =>
      env.DB.prepare("INSERT INTO yz_tea_replies (topic_id, email, alias, station, text, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(topicId, auth.email, p.alias, p.station, text, now).run()
    );
  },

  async journal_add(env, auth, body, now) {
    joined(auth);
    const text = cleanStr(body.text, 201);
    if (!text) fail("先写几句");
    if (text.length > 200) fail("手记限 200 字");
    /* 私密手记仅本人可见，不拦外链与联系方式 */
    await consumeDailyQuota(env, auth.email, "journal", 5, now, "今日手记已五则，明日再来", () =>
      env.DB.prepare("INSERT INTO yz_journal (email, text, at) VALUES (?1, ?2, ?3)").bind(auth.email, text, now).run()
    );
  },

  async journal_delete(env, auth, body) {
    await env.DB.prepare("DELETE FROM yz_journal WHERE id = ?1 AND email = ?2").bind(Number(body.id), auth.email).run();
  },

  async buy_stamp(env, auth, body, now) {
    const denom = Number(body.denom);
    if (!KS.includes(denom)) fail("没有这种邮票");
    const jpath = '$."' + denom + '"';
    const upd = await env.DB.prepare(
      "UPDATE yz_players SET coins = coins - ?1, stamps = json_set(stamps, ?2, COALESCE(json_extract(stamps, ?2), 0) + 1) WHERE email = ?3 AND alias IS NOT NULL AND coins >= ?1"
    ).bind(denom, jpath, auth.email).run();
    if (!upd.meta || upd.meta.changes !== 1) {
      const row = await env.DB.prepare("SELECT alias FROM yz_players WHERE email = ?1").bind(auth.email).first();
      if (!row || !row.alias) fail("先落户");
      fail("铜钱不够，去驿市卖些收成");
    }
  },

  async buy_prop(env, auth, body, now) {
    const propId = String(body.propId || "");
    const isPaper = hasCatalogName(PAPER_CATALOG, propId);
    const isProp = !isPaper && hasCatalogName(PROP_CATALOG, propId);
    if (!isPaper && !isProp) fail("没有这件雅物");
    if (isPaper && (PAPER_CATALOG[propId].seasonSeal ?? -1) >= 0) fail("这款信笺要集齐当季驿印解锁，不用铜钱买");
    const price = Number(isPaper ? PAPER_CATALOG[propId].price : PROP_CATALOG[propId].price) || 0;
    const limit = isPaper ? 1 : (Number(PROP_CATALOG[propId].limit) || 1);

    /* 单事务 batch：只有「铜钱够且持有未达上限」才扣钱，第二条靠 changes()=1 决定是否写入雅物表，全成或全回滚 */
    const results = await env.DB.batch([
      env.DB.prepare(
        "UPDATE yz_players SET coins = coins - ?1 " +
        "WHERE email = ?2 AND alias IS NOT NULL AND coins >= ?1 " +
        "AND COALESCE((SELECT qty FROM yz_props WHERE email = ?2 AND prop_id = ?3), 0) < ?4"
      ).bind(price, auth.email, propId, limit),
      env.DB.prepare(
        "INSERT INTO yz_props (email, prop_id, qty, acquired_at) SELECT ?2, ?3, 1, ?5 FROM (SELECT 1) WHERE changes() = 1 " +
        "ON CONFLICT(email, prop_id) DO UPDATE SET qty = yz_props.qty + 1, acquired_at = ?5"
      ).bind(price, auth.email, propId, limit, now)
    ]);
    if (!results[0] || !results[0].meta || results[0].meta.changes !== 1 || !results[1] || !results[1].meta || results[1].meta.changes !== 1) {
      const pr = await env.DB.prepare("SELECT coins FROM yz_players WHERE email = ?1").bind(auth.email).first();
      if (pr && Number(pr.coins) < price) fail("铜钱不够，去驿市卖些收成");
      fail(isPaper ? "这款信笺已经在你的邮册里了" : "这件雅物已经摆进小院了");
    }

    await logLedger(env, auth.email, "buy_prop", propId, -price, 0, now);
    return { boughtProp: propId };
  },

  async sell(env, auth, body, now) {
    const p = auth.player;
    if (!p.alias) fail("先落户");
    const kind = body.kind === "dish" ? "dish" : "crop";
    const id = String(body.id || "");
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) fail("没有这件收成");
    if (kind === "crop" && !hasCatalogName(CROP_NAMES, id)) fail("没有这件收成");
    if (kind === "dish" && !hasCatalogName(DISH_NAMES, id)) fail("没有这件收成");
    const gain = kind === "dish" ? 6 : cropGain(id);
    const today = dayKey(now);
    const row = await env.DB.prepare("SELECT data FROM gyj_saves WHERE email = ?1").bind(auth.email).first();
    if (!row || !row.data) fail("还没读到这个邮箱的归云居存档，先回归云居种一季再来");
    let data;
    try { data = JSON.parse(row.data); } catch (e) { fail("归云居存档读不出来，先回归云居看一眼"); }
    const box = kind === "dish" ? (data && data.dishes) : (data && data.warehouse);
    if (!box || (Math.floor(Number(box[id]) || 0)) < 1) fail("归云居仓里已经没有这一样了");
    /* 1) 原子扣归云居库存（同时 rev+1），2) 原子加铜钱与当日销量计数；第二步失败补偿库存 */
    const path = "$." + (kind === "dish" ? "dishes" : "warehouse") + '."' + id + '"';
    let upd;
    try {
      upd = await env.DB.prepare("UPDATE gyj_saves SET data = json_set(data, ?1, json_extract(data, ?1) - 1), rev = rev + 1, updated_at = ?2 WHERE email = ?3 AND json_extract(data, ?1) >= 1")
        .bind(path, now, auth.email).run();
    } catch (e) { fail("归云居存档读不出来，先回归云居看一眼"); }
    if (!upd.meta || !upd.meta.changes) fail("归云居仓里已经没有这一样了");
    try {
      const coinUpd = await env.DB.prepare(
        "UPDATE yz_players SET coins = coins + ?1, sold_day = ?2, sold_count = CASE WHEN sold_day = ?2 THEN sold_count + 1 ELSE 1 END " +
        "WHERE email = ?3 AND (sold_day <> ?2 OR sold_count < 20)"
      ).bind(gain, today, auth.email).run();
      if (!coinUpd.meta || coinUpd.meta.changes !== 1) {
        await refundSellStock(env, path, now, auth.email);
        fail("今日驿市已收满 20 份，明日再来");
      }
    } catch (e) {
      if (e && e.user) throw e;
      await refundSellStock(env, path, now, auth.email);
      throw e;
    }
  },

  async claim_gift(env, auth, body, now) {
    const lid = Number(body.letterId);
    if (!Number.isInteger(lid) || lid <= 0) fail("信件编号不对");
    const row = await env.DB.prepare("SELECT id, to_email, state, gift, gift_state FROM yz_letters WHERE id = ?1 AND to_email = ?2").bind(lid, auth.email).first();
    if (!row) fail("查无这封信");
    if (row.state !== "delivered") fail("信还在路上，到了才能拆这份心意");
    const gift = safeJson(row.gift, null);
    const giftOk = !!gift && (gift.kind === "dish" ? hasCatalogName(DISH_NAMES, gift.id) : (gift.kind === "crop" ? hasCatalogName(CROP_NAMES, gift.id) : false));
    if (!giftOk) fail("这封信里没有可收的随礼");

    const cas = await env.DB.prepare("UPDATE yz_letters SET gift_state = 'claimed' WHERE id = ?1 AND to_email = ?2 AND state = 'delivered' AND gift_state = 'pending' AND gift IS NOT NULL").bind(lid, auth.email).run();
    if (!cas.meta || cas.meta.changes !== 1) fail("这份心意已经收过或已心领了");

    const safeReset = async () => {
      try {
        await env.DB.prepare("UPDATE yz_letters SET gift_state = 'pending' WHERE id = ?1 AND to_email = ?2 AND gift_state = 'claimed'").bind(lid, auth.email).run();
      } catch (e2) { console.error("gift_state restore error", e2 && e2.message); }
    };

    let saveRow = null, readFailed = false;
    try { saveRow = await env.DB.prepare("SELECT data FROM gyj_saves WHERE email = ?1").bind(auth.email).first(); }
    catch (e) { readFailed = true; console.error("gyj_saves read error", e && e.message); }
    if (readFailed || !saveRow) {
      await safeReset();
      if (readFailed) fail("入账没成功，心意还在信里，稍后再点一次");
      return { giftNeedFarm: true, giftLetterId: lid };
    }
    let ok = false;
    try { ok = await addFarmItem(env, auth.email, gift.kind, gift.id, 1, now); }
    catch (e) { console.error("gift credit error", e && e.message); }
    if (!ok) { await safeReset(); fail("入账没成功，心意还在信里，稍后再点一次"); }

    await logLedger(env, auth.email, "gift_in", gift.kind + ":" + gift.id, 1, lid, now);
    return { claimedGift: { id: lid, kind: gift.kind, itemId: gift.id, name: gift.name || "" } };
  },

  async keep_gift(env, auth, body, now) {
    const lid = Number(body.letterId);
    if (!Number.isInteger(lid) || lid <= 0) fail("信件编号不对");
    const upd = await env.DB.prepare("UPDATE yz_letters SET gift_state = 'kept' WHERE id = ?1 AND to_email = ?2 AND state = 'delivered' AND gift_state = 'pending' AND gift IS NOT NULL").bind(lid, auth.email).run();
    if (!upd.meta || upd.meta.changes !== 1) fail("这份心意已经处理过了");
    return { keptGift: true };
  },

  async visit(env, auth, body, now) {
    const p = auth.player;
    if (!p.alias) return;
    const st = Number(body.station);
    if (!(Number.isInteger(st) && st >= 0 && st <= 24)) return;
    const visited = safeJson(p.visited, []);
    if (!visited.includes(st)) { visited.push(st); await env.DB.prepare("UPDATE yz_players SET visited = ?1 WHERE email = ?2").bind(JSON.stringify(visited), auth.email).run(); }
  },

  async report(env, auth, body, now) {
    joined(auth);
    const kind = String(body.kind || "");
    const id = Number(body.id);
    const map = { note: ["yz_notes"], shelf: ["yz_shelf"], wall: ["yz_walls"], tea: ["yz_tea"], tea_reply: ["yz_tea_replies"] };
    if (!map[kind] || !Number.isInteger(id)) fail("举报对象不对");
    const table = map[kind][0];
    const row = await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ?1 AND status = 'ok'`).bind(id).first();
    if (!row) fail("这条内容已不在了");
    if (row.email === auth.email) fail("不用举报自己写的话");
    const ins = await env.DB.prepare("INSERT OR IGNORE INTO yz_reports (kind, ref_id, reporter, reason, at) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(kind, id, auth.email, oneLine(body.reason, 40), now).run();
    /* 不自动隐藏，交由站长用 scripts/yizhan-admin.py 人工审核 */
    return { alreadyReported: !ins.meta || ins.meta.changes === 0 };
  },

  async set_doorplate(env, auth, body, now) {
    joined(auth);
    const dp = String(body.doorplate || "");
    if (dp) {
      if (!hasCatalogName(DOORPLATE_CATALOG, dp)) fail("没有这款门牌装扮");
      const row = await env.DB.prepare("SELECT qty FROM yz_props WHERE email = ?1 AND prop_id = ?2").bind(auth.email, dp).first();
      if (!row || Number(row.qty) < 1) fail("还没集到解锁这款门牌的成就邮票");
    }
    await env.DB.prepare("UPDATE yz_players SET doorplate = ?1 WHERE email = ?2").bind(dp, auth.email).run();
    return {};
  }
};

async function refundSellStock(env, path, now, email) {
  try {
    await env.DB.prepare("UPDATE gyj_saves SET data = json_set(data, ?1, COALESCE(json_extract(data, ?1), 0) + 1), rev = rev + 1, updated_at = ?2 WHERE email = ?3")
      .bind(path, now, email).run();
  } catch (e) { console.error("sell refund error", e && e.message); }
}

function hasCatalogName(map, id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(map, id);
}

function farmPath(kind, id) {
  const box = kind === "dish" ? "dishes" : "warehouse";
  return "$." + box + '."' + id + '"';
}

async function hasFarmItem(env, email, kind, id) {
  try {
    const row = await env.DB.prepare("SELECT data FROM gyj_saves WHERE email = ?1").bind(email).first();
    if (!row || !row.data) return false;
    const d = JSON.parse(row.data);
    const box = kind === "dish" ? (d && d.dishes) : (d && d.warehouse);
    return !!(box && Math.floor(Number(box[id]) || 0) >= 1);
  } catch { return false; }
}

async function addFarmItem(env, email, kind, id, delta, now) {
  const path = farmPath(kind, id);
  let r;
  if (delta < 0) {
    /* 编号参数 ?N 指向固定槽位：?1=path ?2=带符号delta ?3=now ?4=email ?5=扣减绝对值 */
    r = await env.DB.prepare("UPDATE gyj_saves SET data = json_set(data, ?1, CAST(COALESCE(json_extract(data, ?1), 0) AS INTEGER) + ?2), rev = rev + 1, updated_at = ?3 WHERE email = ?4 AND CAST(COALESCE(json_extract(data, ?1), 0) AS INTEGER) >= ?5")
      .bind(path, delta, now, email, -delta).run();
  } else {
    r = await env.DB.prepare("UPDATE gyj_saves SET data = json_set(data, ?1, CAST(COALESCE(json_extract(data, ?1), 0) AS INTEGER) + ?2), rev = rev + 1, updated_at = ?3 WHERE email = ?4")
      .bind(path, delta, now, email).run();
  }
  return !!(r.meta && r.meta.changes === 1);
}

async function refundSendStamps(env, email, used, today) {
  try {
    await env.DB.prepare(
      "UPDATE yz_players SET stamps = json_set(stamps, " +
      "'$.\"1\"', COALESCE(json_extract(stamps, '$.\"1\"'), 0) + ?1, " +
      "'$.\"2\"', COALESCE(json_extract(stamps, '$.\"2\"'), 0) + ?2, " +
      "'$.\"4\"', COALESCE(json_extract(stamps, '$.\"4\"'), 0) + ?3, " +
      "'$.\"8\"', COALESCE(json_extract(stamps, '$.\"8\"'), 0) + ?4), " +
      "sent_count = CASE WHEN sent_day = ?5 AND sent_count > 0 THEN sent_count - 1 ELSE sent_count END WHERE email = ?6"
    ).bind(used["1"], used["2"], used["4"], used["8"], today, email).run();
  } catch (e) { console.error("send_letter refund error", e && e.message); }
}

async function ownedAssets(env, email) {
  const props = {};
  const pRows = await env.DB.prepare("SELECT prop_id, qty FROM yz_props WHERE email = ?1 AND qty > 0").bind(email).all();
  for (const r of (pRows.results || [])) {
    const pid = String(r.prop_id || "");
    if (pid && (Object.prototype.hasOwnProperty.call(PROP_CATALOG, pid) ||
      hasCatalogName(PAPER_CATALOG, pid) || hasCatalogName(DOORPLATE_CATALOG, pid))) {
      props[pid] = Number(r.qty) || 0;
    }
  }
  const sRows = await env.DB.prepare("SELECT term FROM yz_seals WHERE email = ?1").bind(email).all();
  const termSet = new Set((sRows.results || []).map(r => r.term));
  const papers = [];
  for (const pid of Object.keys(PAPER_CATALOG)) {
    const item = PAPER_CATALOG[pid];
    const ss = item.seasonSeal ?? -1;
    if (ss < 0) {
      if (Object.prototype.hasOwnProperty.call(props, pid) && props[pid] > 0) papers.push(pid);
    } else {
      const termNames = STATIONS.filter(s => s.domain === ss).map(s => s.jie);
      if (termNames.length === 6 && termNames.every(t => termSet.has(t))) papers.push(pid);
    }
  }
  return { props, papers };
}

async function tryAwardSeal(env, email, termIndex, via, now) {
  try {
    const win = currentTermWindow(now);
    if (!win || win.termIndex !== termIndex) return;
    await env.DB.prepare("INSERT OR IGNORE INTO yz_seals (email, term, via, at) VALUES (?1, ?2, ?3, ?4)")
      .bind(email, win.term, via, now).run();
  } catch (e) { console.error("seal award error", e && e.message); }
}

/* 成就邮票：只按现有业务表统计行为里程碑，达标即落一枚纪念邮票；
   若该成就附带门牌装扮，则写入 yz_props（纯外观，不发铜钱、不改种田数值）。 */
async function syncAchievements(env, email, now, sealRows, visited) {
  if (!email || typeof ACHIEVEMENT_CATALOG !== "object") return { awarded: [], metrics: {} };
  const r = await env.DB.prepare(
    "SELECT " +
    "(SELECT COUNT(*) FROM yz_notes WHERE email = ?1 AND status = 'ok') AS notes, " +
    "(SELECT COUNT(*) FROM yz_letters WHERE from_email = ?1) AS sent, " +
    "(SELECT COUNT(*) FROM yz_picked WHERE email = ?1) AS picked, " +
    "(SELECT COUNT(*) FROM yz_shelf WHERE email = ?1 AND status = 'ok') AS shelf, " +
    "(SELECT COUNT(*) FROM yz_tea WHERE email = ?1 AND status = 'ok') AS tea, " +
    "(SELECT COUNT(*) FROM yz_tea_replies WHERE email = ?1 AND status = 'ok') AS teaReplies"
  ).bind(email).first();
  const termSet = new Set((sealRows || []).map(s => s.term));
  let seasonSeals = 0;
  for (let di = 0; di < 4; di++) {
    const cnt = STATIONS.filter(s => s.domain === di && termSet.has(s.jie)).length;
    if (cnt > seasonSeals) seasonSeals = cnt;
  }
  const metrics = {
    notes: Number(r && r.notes) || 0,
    sent: Number(r && r.sent) || 0,
    picked: Number(r && r.picked) || 0,
    seals: (sealRows || []).length,
    shelf: Number(r && r.shelf) || 0,
    tea: Number(r && r.tea) || 0,
    teaReplies: Number(r && r.teaReplies) || 0,
    visited: Array.isArray(visited) ? visited.length : 0,
    seasonSeals
  };
  const aRes = await env.DB.prepare("SELECT ach_id FROM yz_achievements WHERE email = ?1").bind(email).all();
  const have = new Set((aRes.results || []).map(x => x.ach_id));
  const stmts = [], newly = [];
  for (const aid of Object.keys(ACHIEVEMENT_CATALOG)) {
    if (have.has(aid)) continue;
    const a = ACHIEVEMENT_CATALOG[aid];
    if ((metrics[a.metric] || 0) < Number(a.target)) continue;
    stmts.push(env.DB.prepare("INSERT OR IGNORE INTO yz_achievements (email, ach_id, at) VALUES (?1, ?2, ?3)")
      .bind(email, aid, now));
    if (a.doorplate && hasCatalogName(DOORPLATE_CATALOG, a.doorplate)) {
      stmts.push(env.DB.prepare("INSERT OR IGNORE INTO yz_props (email, prop_id, qty, acquired_at) VALUES (?1, ?2, 1, ?3)")
        .bind(email, a.doorplate, now));
    }
    newly.push(a.name);
  }
  if (stmts.length) await env.DB.batch(stmts);
  return { awarded: newly, metrics };
}

async function logLedger(env, email, kind, item, delta, refId, now) {
  try {
    await env.DB.prepare("INSERT INTO gyj_ledger (email, kind, item, delta, ref_id, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(email, kind, item || "", Number(delta) || 0, Number(refId) || 0, now).run();
  } catch (e) { console.error("ledger error", kind, e && e.message); }
}

/* 邮票：1/2/4/8 文，凑够邮资即可，多贴不退 */
function pickStamps(stockIn, postage) {
  const stock = Object.assign({ "1": 0, "2": 0, "4": 0, "8": 0 }, stockIn || {});
  let rem = postage; const used = [];
  for (const d of [8, 4, 2, 1]) {
    while (rem >= d && stock[d] > 0) { stock[d]--; rem -= d; used.push(d); }
  }
  if (rem > 0) {
    const cands = KS.filter(d => stock[d] > 0 && d >= rem).sort((a, b) => a - b);
    if (!cands.length) return null;
    stock[cands[0]]--; used.push(cands[0]);
  }
  return { used: used.sort((a, b) => b - a), stock };
}

/* ============ 世界顶栏轻量汇总（少量主键/索引小查询，不拉全量列表） ============ */
function currentTermWindow(nowMs) {
  const sec = Math.floor(nowMs / 1000);
  for (const w of TERM_WINDOWS) {
    if (w.startUnix <= sec && sec < w.endUnix) return w;
  }
  return null;
}

function normStamps(raw) {
  const st = safeJson(raw, { "1": 0, "2": 0, "4": 0, "8": 0 });
  const out = { "1": 0, "2": 0, "4": 0, "8": 0 };
  for (const k of KS) out[String(k)] = Math.max(0, Math.floor(Number(st[k]) || 0));
  return out;
}

async function buildSummary(env, email, now) {
  const win = currentTermWindow(now);
  const base = {
    now,
    term: win ? win.term : "",
    termIndex: win ? win.termIndex : -1,
    stationIndex: win ? win.stationIndex : -1,
    me: null,
  };
  if (!email) return base;
  const p = await env.DB.prepare("SELECT alias, station, coins, stamps FROM yz_players WHERE email = ?1").bind(email).first();
  const unreadRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_letters WHERE to_email = ?1 AND state = 'delivered' AND read_at IS NULL").bind(email).first();
  const saveRow = await env.DB.prepare("SELECT data FROM gyj_saves WHERE email = ?1").bind(email).first();
  let stockCount = 0;
  if (saveRow && saveRow.data) {
    try {
      const d = JSON.parse(saveRow.data);
      for (const box of [d && d.warehouse, d && d.dishes]) {
        if (box && typeof box === "object") {
          for (const k of Object.keys(box)) {
            const n = Math.floor(Number(box[k]) || 0);
            if (n > 0) stockCount += n;
          }
        }
      }
    } catch {}
  }
  base.me = {
    alias: p ? (p.alias || null) : null,
    station: p && p.station !== null && p.station !== undefined ? Number(p.station) : null,
    joined: !!(p && p.alias),
    coins: p ? (Number(p.coins) || 0) : 0,
    stamps: normStamps(p ? p.stamps : null),
    unread: unreadRow ? (Number(unreadRow.c) || 0) : 0,
    stockCount,
  };
  if (typeof ownedAssets === "function") {
    try { const oa = await ownedAssets(env, email); base.me.props = oa.props; base.me.papers = oa.papers; } catch {}
  }
  return base;
}
