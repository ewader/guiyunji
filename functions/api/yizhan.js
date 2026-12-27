/**
 * 归云驿站 1.0 · 接口（Cloudflare Pages Functions + D1，绑定名 DB）
 *
 * POST /api/yizhan   { action, ...payload }
 * 登录态：Authorization: Bearer <token>（邮箱 + 6 位验证码换来的会话，30 天有效）
 *
 * 无会话可调：state（游客只读）、auth_request、auth_verify
 * 有会话可调：join / post_note / delete_note / publish_shelf / delete_shelf / send_letter /
 *   read_letter / pick_lost / resolve_pick / post_wall / post_tea / tea_reply /
 *   journal_add / journal_delete / buy_stamp / sell / visit / report / logout
 * 除 auth_* 与 logout 外，成功都返回完整的 state（前端直接整包替换）。
 *
 * 环境变量：
 *   DB（D1 绑定，必须）
 *   RESEND_API_KEY（Resend 发验证码；不配则验证码直接返回在 devCode 里，只适合本地/测试）
 *   YZ_MAIL_FROM（发件人，如「归云驿站 <yizhan@guiyun.org>」，域名需在 Resend 验证）
 *   YZ_DAY_SECONDS（可选，一「日」多少秒，默认 86400；本地测试可以设 2）
 *   YZ_DEV（可选，'1' 时允许 send_letter 带 forceLose 强制丢信，便于测试）
 */

const SITE_HOSTS = new Set(["www.guiyun.org", "guiyun.org", "guiyunji.pages.dev", "localhost", "127.0.0.1"]);
const MAX_BODY = 16 * 1024;
const HOUR = 3600000;
const REAL_DAY = 86400000;

const DOMAINS = ["春台", "荷浦", "秋陵", "雪原"];
const STATIONS = [
  { jie: "立春", name: "柳眼渡", brief: "河柳初黄，风里已有咬春盘的香气", resident: "柳烟客" },
  { jie: "雨水", name: "烟雨津", brief: "獭祭鱼，鸿雁北来，渡口一片烟雨", resident: "听雨生" },
  { jie: "惊蛰", name: "闻雷坡", brief: "一声春雷，桃花始华，仓庚初鸣", resident: "闻雷子" },
  { jie: "春分", name: "玄鸟台", brief: "燕子归梁，台上有人竖蛋，纸鸢试风", resident: "玄鸟客" },
  { jie: "清明", name: "纸鸢坪", brief: "插柳踏青，坪上纸鸢比云高", resident: "纸鸢客" },
  { jie: "谷雨", name: "牡丹坡", brief: "牡丹吐蕊，坡下新煎谷雨茶", resident: "牡丹客" },
  { jie: "立夏", name: "新绿坞", brief: "称人斗蛋，坞里尝三新", resident: "新绿客" },
  { jie: "小满", name: "苦菜陂", brief: "苦菜秀，麦穗渐黄，陂上风暖", resident: "苦菜翁" },
  { jie: "芒种", name: "煮梅渡", brief: "送花神，煮青梅，渡口梅香", resident: "煮梅客" },
  { jie: "夏至", name: "荷风渡", brief: "昼最长，荷风送扇，一碗夏至面", resident: "荷风客" },
  { jie: "小暑", name: "晒书台", brief: "晒书晒衣，台头一壶伏茶", resident: "晒书客" },
  { jie: "大暑", name: "流萤浦", brief: "腐草为萤，浦上星火点点", resident: "流萤客" },
  { jie: "立秋", name: "梧桐阶", brief: "一叶梧桐报秋，阶前凉风初至", resident: "梧桐客" },
  { jie: "处暑", name: "雁回原", brief: "鹰乃祭鸟，原上放灯，暑气渐收", resident: "放灯客" },
  { jie: "白露", name: "蒹葭渚", brief: "蒹葭苍苍，渚边收露煮茶", resident: "蒹葭客" },
  { jie: "秋分", name: "桂影台", brief: "桂子月中落，台前祭月竖蛋", resident: "桂影客" },
  { jie: "寒露", name: "菊华篱", brief: "菊有黄华，篱下有人登高携酒", resident: "菊华客" },
  { jie: "霜降", name: "枫叶渡", brief: "霜叶红透，渡口柿子正甜", resident: "枫叶客" },
  { jie: "立冬", name: "藏冬坞", brief: "水始冰，坞里酿酒补冬", resident: "藏冬客" },
  { jie: "小雪", name: "腌菜坊", brief: "虹藏不见，坊间腌菜挂腊味", resident: "腌菜翁" },
  { jie: "大雪", name: "围炉轩", brief: "雪落无声，轩中炉火正暖", resident: "围炉客" },
  { jie: "冬至", name: "数九台", brief: "一阳初生，台上画消寒图，数九待春", resident: "数九客" },
  { jie: "小寒", name: "探梅坳", brief: "鹊始巢，坳里腊梅初放", resident: "探梅客" },
  { jie: "大寒", name: "守岁台", brief: "岁除将至，台上扫尘备年货", resident: "守岁客" }
];
const HUB = { jie: "归云", name: "归云驿", brief: "云京总驿，钱庄与邮册总社所在", resident: "总驿丞" };
const THEMES = ["山中来信", "四时来信", "读书札记", "闲谈杂记"];
const SIGNS = ["留笺", "投宿", "过客"];
const SHED_COUNT = 5;
const KS = [1, 2, 4, 8];
const SELL_GAINS = [1, 2, 6];

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const ALIAS_RE = /^[\u4e00-\u9fa5A-Za-z0-9_]{2,8}$/;
const CONTACT_RE = /(https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[a-z]{2,}|\d{7,}|加我|微信|威信|薇信|vx|wx|qq)/i;
const BANNED_RE = /(色情|约炮|嫖娼|博彩|下注|赌博|裸聊|办证|代考|加微|加V|加v|外围|反动|法轮)/;

/* 归云居作物 / 熟食 id → 名称，用来读 gyj_saves 给行囊做「山居纪事」与驿市 */
const CROP_NAMES = { baicai: "白菜", luobo: "萝卜", jiuhuang: "韭黄", suan: "蒜", jiucai: "韭菜", cha: "茶", gua: "西瓜", dao: "稻", ou: "莲", ju: "菊", dongsun: "冬笋", biqi: "荸荠", mai: "麦", dou: "豆", jiecai: "芥菜", yumi: "玉米", yu: "芋", lajiao: "辣椒", nangua: "南瓜", donggua: "冬瓜", huanggua: "黄瓜", kugua: "苦瓜", xianggua: "香瓜", qiezi: "茄子", huasheng: "花生", youcai: "油菜", sigua: "丝瓜", hulu: "葫芦", shanyao: "山药", baihe: "百合", yimi: "薏米", ganzhe: "甘蔗", cong: "葱", jiang: "姜", huajiao: "花椒", manjing: "蔓菁", dongkui: "冬葵", gailan: "芥蓝", xiancai: "苋菜", kucai: "苦菜", shu: "黍", ji: "稷", liang: "粱", lingjiao: "菱", jiaobai: "茭白", cigu: "慈姑", shuiqin: "水芹", qianshi: "芡实", chuncai: "莼菜", luwei: "芦苇", changpu: "菖蒲", shi: "柿", lizi: "栗", putao: "葡萄", juzi: "橘", tao: "桃", xing: "杏", li: "梨", zao: "枣", shiliu: "石榴", pipa: "枇杷", yangmei: "杨梅", lizhi: "荔枝", pingguo: "苹果", cheng: "橙", hetao: "核桃", mei: "梅", gui: "桂花", shuixian: "水仙", lamei: "蜡梅", yinxing: "银杏", song: "松", liu: "柳", huai: "槐", yuqian: "榆", sang: "桑", feng: "枫", mian: "棉", ma: "麻", lancao: "蓝草", ai: "艾", laliao: "辣蓼", honghua: "红花", zicao: "紫草", zhu: "竹" };
const DISH_NAMES = { "cuoliu-baicai": "醋溜白菜", "luobo-tang": "萝卜煨汤", "yaochun-bing": "咬春饼", "jiucai-hezi": "韭菜盒子", "laba-suan": "腊八蒜", "zha-cai": "菹（冬腌菜）", "lianzi-zhou": "莲子粥", "bing-xigua": "冰镇西瓜", "xue-shui-cha": "雪水烹茶", "juhua-yin": "菊花饮", "ou-fen": "藕粉", "yanduxian": "腌笃鲜", "xin-mi-fan": "新米饭", "chun-jiu": "酿春酒", "biqi-tang": "荸荠甜汤", "nian-zhuan": "碾馔", "mo-doufu": "小磨豆腐", "xuecai-dongsun": "雪菜炒冬笋", "wei-yumi": "灶灰煨玉米", "guihua-tangyu-miao": "桂花糖芋苗", "mahuoguo": "麻辣锅底", "zheng-nangua": "蒸老南瓜", "donggua-tang": "清炖冬瓜汤", "pai-huanggua": "蒜泥拍黄瓜", "liangban-kugua": "凉拌苦瓜", "zhen-xianggua": "井水镇香瓜", "suanni-qiezi": "蒜泥蒸茄子", "yanshui-huasheng": "盐水煮花生", "qingchao-caitai": "清炒菜薹", "qingchao-sigua": "清炒丝瓜", "shanyao-zhou": "山药粥", "baihe-zhengli": "百合蒸梨", "yimi-zhou": "薏米祛湿粥", "ganzhe-biqi-shui": "甘蔗马蹄水", "hongtang-jiangcha": "红糖姜茶", "congyou-banmian": "葱油拌面", "yanshui-lingjiao": "盐水菱角", "youmen-jiaobai": "油焖茭白", "shuiqin-xianggan": "水芹拌香干", "chuncai-geng": "莼菜羹", "shi-bing": "柿饼", "tang-chao-lizi": "糖炒栗子", "jing-zhen-putao": "井镇葡萄", "tan-wei-juzi": "炭煨橘子", "yangmei-yin": "杨梅饮", "meihua-cha": "梅花茶", "zhutong-fan": "竹筒饭", "ai-qingtuan": "艾草青团", "tian-jiuniang": "甜酒酿", "huangliang-fan": "黄粱饭" };
/* 驿市收成价：粮果茶与稀罕物 2 文，寻常菜蔬 1 文，做好的熟食 6 文 */
const SELL_TIER2 = new Set(["dao", "mai", "yumi", "dou", "shu", "ji", "liang", "cha", "gua", "biqi", "ou", "dongsun", "lingjiao", "jiaobai", "baihe", "yimi", "ganzhe", "huasheng", "shanyao", "shi", "lizi", "putao", "juzi", "tao", "xing", "li", "zao", "shiliu", "pipa", "yangmei", "lizhi", "pingguo", "cheng", "hetao", "mei", "gui", "shuixian", "lamei"]);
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

function corsHeaders(request) {
  const h = { Vary: "Origin" };
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (SITE_HOSTS.has(host) || host.endsWith(".guiyunji.pages.dev")) {
        h["Access-Control-Allow-Origin"] = origin;
        h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
        h["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
        h["Access-Control-Max-Age"] = "86400";
      }
    } catch {}
  }
  return h;
}
function json(data, status = 200, request) {
  const headers = Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, request ? corsHeaders(request) : {});
  return new Response(JSON.stringify(data), { status, headers });
}
function fail(msg, status = 400) { const e = new Error(msg); e.user = msg; e.status = status; throw e; }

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
    if (action === "state") {
      await settleAll(env, now);
      return json(Object.assign({ ok: true }, await buildState(env, auth ? auth.email : null, now)), 200, request);
    }
    /* 首页「今日驿笺」：只给公开的最近几笺、几封信，不带邮箱与全量数据 */
    if (action === "home") {
      await settleAll(env, now);
      const notesRes = await env.DB.prepare("SELECT id, sign, text, alias, station, at FROM yz_notes WHERE status = 'ok' ORDER BY at DESC LIMIT 3").all();
      const shelfRes = await env.DB.prepare("SELECT id, title, theme, body, alias, station, at FROM yz_shelf WHERE status = 'ok' ORDER BY at DESC LIMIT 2").all();
      return json({ ok: true, now, notes: notesRes.results || [], shelf: shelfRes.results || [] }, 200, request);
    }
    if (!auth) fail("请先登录（邮箱验证码）", 401);
    const fn = MUTATIONS[action];
    if (!fn) fail("不支持的操作", 400);
    if (auth.player.banned_until && auth.player.banned_until > now && action !== "report") fail("这个账号暂时被停用，过些日子再来", 403);
    await settleAll(env, now);
    const ret = await fn(env, auth, body, now);
    await settleAll(env, now);
    const st = await buildState(env, auth.email, now);
    if (ret && typeof ret === "object") Object.assign(st, ret);
    return json(Object.assign({ ok: true }, st), 200, request);
  } catch (e) {
    if (e && e.user) return json({ ok: false, error: e.user }, e.status || 400, request);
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
  await env.DB.prepare("DELETE FROM yz_codes WHERE expires_at < ?1").bind(now - HOUR).run();
  const last = await env.DB.prepare("SELECT created_at FROM yz_codes WHERE email = ?1 ORDER BY id DESC LIMIT 1").bind(email).first();
  if (last && now - last.created_at < 55 * 1000) {
    /* 刚发过：不重发，也不当失败——告诉前端验证码已在邮箱里，直接露出验证码输入框 */
    const wait = Math.max(1, Math.ceil((55 * 1000 - (now - last.created_at)) / 1000));
    if (!env.RESEND_API_KEY) {
      const row = await env.DB.prepare("SELECT code, expires_at FROM yz_codes WHERE email = ?1 ORDER BY id DESC LIMIT 1").bind(email).first();
      if (row && row.expires_at > now) return json({ ok: true, sent: false, already: true, wait, devCode: row.code }, 200, request);
    }
    return json({ ok: true, sent: false, already: true, wait }, 200, request);
  }
  const hourCount = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_codes WHERE email = ?1 AND created_at > ?2").bind(email, now - HOUR).first();
  if (hourCount && hourCount.c >= 6) fail("这一小时发得太多了，歇会儿再来");
  const code = randCode();
  await env.DB.prepare("INSERT INTO yz_codes (email, code, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(email, code, now + 10 * 60 * 1000, now).run();
  if (env.RESEND_API_KEY) {
    const ok = await sendMail(env, email, code);
    if (!ok) fail("验证码邮件没寄出去，稍后再试", 502);
    return json({ ok: true, sent: true }, 200, request);
  }
  /* 没配邮件服务：验证码直接返回，只用于本地 / 测试环境 */
  return json({ ok: true, sent: false, devCode: code }, 200, request);
}

async function authVerify(env, body, request, now) {
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  if (!EMAIL_RE.test(email)) fail("邮箱格式不对");
  if (!/^\d{6}$/.test(code)) fail("验证码是 6 位数字");
  const row = await env.DB.prepare("SELECT * FROM yz_codes WHERE email = ?1 AND code = ?2 ORDER BY id DESC LIMIT 1").bind(email, code).first();
  if (!row) fail("验证码不对");
  if (row.expires_at < now) fail("验证码过期了，重新发一封");
  await env.DB.prepare("DELETE FROM yz_codes WHERE email = ?1").bind(email).run();
  const player = await env.DB.prepare("SELECT email FROM yz_players WHERE email = ?1").bind(email).first();
  if (!player) {
    await env.DB.prepare("INSERT INTO yz_players (email, joined_at, last_seen, created_at) VALUES (?1, NULL, ?2, ?2)").bind(email, now).run();
  }
  const token = randToken();
  await env.DB.prepare("INSERT INTO yz_sessions (token, email, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)")
    .bind(token, email, now + 30 * REAL_DAY, now).run();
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
  const runs = [];
  const ins = (sql, ...args) => runs.push(env.DB.prepare(sql).bind(...args));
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
  await env.DB.prepare("INSERT OR REPLACE INTO yz_meta (k, v) VALUES ('seed_v', '1')").run();
}

/* ============ 时间推进（懒结算，不用定时任务） ============ */
async function settleAll(env, now) {
  const D = dayMs(env);
  // 1) 在途丢信
  const cand = await env.DB.prepare("SELECT * FROM yz_letters WHERE state = 'transit' AND lost_hop IS NOT NULL").all();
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
  // 2) 到站
  const trans = await env.DB.prepare("SELECT * FROM yz_letters WHERE state = 'transit'").all();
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
async function buildState(env, email, now) {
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
      soldToday: profileRow.sold_day === today ? (profileRow.sold_count || 0) : 0
    };
    farm = await farmSummary(env, me);
  }

  const notesRes = await env.DB.prepare("SELECT id, email, alias, station, sign, text, at FROM yz_notes WHERE status = 'ok' ORDER BY at DESC LIMIT 120").all();
  const shelfRes = await env.DB.prepare("SELECT id, email, alias, station, title, theme, body, at FROM yz_shelf WHERE status = 'ok' ORDER BY at DESC LIMIT 120").all();
  const teaRes = await env.DB.prepare("SELECT id, email, alias, station, shed, title, body, at FROM yz_tea WHERE status = 'ok' ORDER BY at DESC LIMIT 80").all();
  const repRes = await env.DB.prepare("SELECT r.id, r.topic_id, r.email, r.alias, r.station, r.text, r.at FROM yz_tea_replies r JOIN yz_tea t ON t.id = r.topic_id WHERE r.status = 'ok' AND t.status = 'ok' ORDER BY r.at ASC").all();
  const wallRes = await env.DB.prepare("SELECT id, email, alias, station, text, at FROM yz_walls WHERE status = 'ok' ORDER BY at DESC LIMIT 400").all();
  const lostRes = await env.DB.prepare("SELECT id, from_email, from_alias, from_station, to_alias, to_station, lost_at, pickable_at, station, stamp_denom, title, theme FROM yz_lost ORDER BY lost_at DESC LIMIT 120").all();

  const notes = (notesRes.results || []).map(r => ({ id: r.id, sign: r.sign, text: r.text, alias: r.alias, station: r.station, at: r.at, mine: !!me && r.email === me }));
  const shelf = (shelfRes.results || []).map(r => ({ id: r.id, title: r.title, theme: r.theme, body: r.body, alias: r.alias, station: r.station, at: r.at, mine: !!me && r.email === me }));
  const replyMap = {};
  (repRes.results || []).forEach(r => { (replyMap[r.topic_id] = replyMap[r.topic_id] || []).push({ id: r.id, alias: r.alias, station: r.station, at: r.at, text: r.text, mine: !!me && r.email === me }); });
  const tea = (teaRes.results || []).map(r => ({ id: r.id, shed: r.shed, title: r.title, body: r.body, alias: r.alias, station: r.station, at: r.at, mine: !!me && r.email === me, replies: replyMap[r.id] || [] }));
  const walls = {};
  (wallRes.results || []).forEach(r => { (walls[r.station] = walls[r.station] || []).push({ id: r.id, alias: r.alias, station: r.station, text: r.text, at: r.at, mine: !!me && r.email === me }); });
  const lost = (lostRes.results || []).map(r => ({ id: r.id, fromAlias: r.from_alias, fromStation: r.from_station, toAlias: r.to_alias, toStation: r.to_station, lostAt: r.lost_at, pickableAt: r.pickable_at, station: r.station, stampDenom: r.stamp_denom, title: r.title || "", theme: r.theme || "", fromSelf: !!me && r.from_email === me }));

  let letters = [], picked = [], journal = [];
  if (me) {
    const lRes = await env.DB.prepare("SELECT * FROM yz_letters WHERE from_email = ?1 OR to_email = ?1 ORDER BY id DESC LIMIT 300").bind(me).all();
    letters = (lRes.results || []).filter(r => r.state !== "rescued").map(r => {
      const path = safeJson(r.path, []);
      const isIn = r.to_email === me;
      const arriveAt = r.sent_at + r.hops * D;
      const o = {
        id: r.id, dir: isIn ? "in" : "out",
        fromAlias: r.from_alias, fromStation: r.from_station, toAlias: r.to_alias, toStation: r.to_station,
        title: r.title || "", theme: r.theme || "", body: r.body,
        postage: r.postage, stampDenoms: safeJson(r.stamp_denoms, []),
        sentAt: r.sent_at, arriveAt, hops: r.hops, path, state: r.state, read: !!r.read_at,
        extra: r.extra || "", extraBy: r.extra_by || ""
      };
      if (r.state === "lost" || r.state === "burned" || r.state === "rescued") { o.lostAt = r.lost_at; o.lostStation = r.lost_station; o.revealAt = r.reveal_at || (arriveAt + D); }
      return o;
    });
    const pRes = await env.DB.prepare("SELECT * FROM yz_picked WHERE email = ?1 ORDER BY picked_at DESC LIMIT 60").bind(me).all();
    picked = (pRes.results || []).map(r => ({ id: r.id, mode: r.mode, extra: r.extra || "", fromAlias: r.from_alias, fromStation: r.from_station, toAlias: r.to_alias, toStation: r.to_station, pickedAt: r.picked_at, arriveAt: r.arrive_at, done: !!r.done }));
    const jRes = await env.DB.prepare("SELECT id, text, at FROM yz_journal WHERE email = ?1 ORDER BY at DESC LIMIT 100").bind(me).all();
    journal = (jRes.results || []).map(r => ({ id: r.id, text: r.text, at: r.at }));
  }

  return {
    now, daySeconds: D / 1000, mode: "cloud",
    profile, notes, shelf, tea, walls, lost, letters, picked, journal, farm
  };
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
      if (n > 0 && CROP_NAMES[id]) market.push({ kind: "crop", id, name: CROP_NAMES[id], n, gain: cropGain(id) });
    });
    const ds = (d.dishes && typeof d.dishes === "object") ? d.dishes : {};
    Object.keys(ds).forEach(id => {
      const n = Math.floor(Number(ds[id]) || 0);
      if (n > 0 && DISH_NAMES[id]) market.push({ kind: "dish", id, name: DISH_NAMES[id], n, gain: 6 });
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
async function playerAlias(env, email) { const p = await env.DB.prepare("SELECT alias FROM yz_players WHERE email = ?1").bind(email).first(); return p && p.alias ? p.alias : "山中客"; }

const MUTATIONS = {
  async join(env, auth, body, now) {
    const p = auth.player;
    if (p.alias) fail("已经落户了");
    const alias = oneLine(body.alias, 12);
    const station = Number(body.station);
    if (!ALIAS_RE.test(alias)) fail("别号取 2–8 个字：汉字、字母或数字");
    if (!(Number.isInteger(station) && station >= 0 && station <= 24)) fail("请选一驿落户");
    if (badText(alias)) fail("这个别号不太合适，换一个吧");
    const dup = await env.DB.prepare("SELECT email FROM yz_players WHERE station = ?1 AND alias = ?2 AND email <> ?3").bind(station, alias, auth.email).first();
    if (dup) fail("此驿已有同名，换个别号吧");
    try {
      await env.DB.prepare("UPDATE yz_players SET alias = ?1, station = ?2, joined_at = ?3, visited = ?4 WHERE email = ?5")
        .bind(alias, station, now, JSON.stringify([station]), auth.email).run();
    } catch (e) { fail("此驿已有同名，换个别号吧"); }
    // 两封见面信
    const D = dayMs(env);
    const welcomes = [
      { fs: 24, fa: "总驿丞", body: "新客落户，老朽代归云洲二十四驿问一声好。\n这里的信，一日走一驿，最远不过八日。路上若有闪失，信会落到失物处，等有缘人拾起。\n不急，慢慢来。", stamps: "[2]" },
      { fs: 3, fa: "玄鸟客", body: "听说驿路新来了一位邻居，不知高姓雅号，先寄一笺问好。\n春分台上纸鸢正等着风，改日若能通信，也算一桩缘法。", stamps: "[4]" }
    ];
    for (const w of welcomes) {
      const hops = hopsOf(w.fs, station);
      const path = pathBetween(w.fs, station);
      const sentAt = now - (hops + 1) * D;
      await env.DB.prepare("INSERT INTO yz_letters (from_email, from_alias, from_station, to_email, to_alias, to_station, to_npc, is_reply, title, theme, body, postage, stamp_denoms, sent_at, hops, path, state, reply_done) VALUES (NULL, ?1, ?2, ?3, ?4, ?5, 0, 1, '', '', ?6, ?7, ?8, ?9, ?10, ?11, 'transit', 1)")
        .bind(w.fa, w.fs, auth.email, alias, station, w.body, hops, w.stamps, sentAt, hops, JSON.stringify(path)).run();
    }
  },

  async post_note(env, auth, body, now) {
    const p = joined(auth);
    const text = oneLine(body.text, 61);
    const sign = SIGNS.includes(body.sign) ? body.sign : "留笺";
    if (!text) fail("先写一两句");
    if (text.length > 60) fail("驿笺限 60 字");
    if (badText(text)) fail("这里有不合驿规的字眼，换个说法吧");
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_notes WHERE email = ?1 AND at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 3) fail("今日驿笺已留了三张，明日再来");
    await env.DB.prepare("INSERT INTO yz_notes (email, alias, station, sign, text, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(auth.email, p.alias, p.station, sign, text, now).run();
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
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_shelf WHERE email = ?1 AND at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 3) fail("今日驿书已贴了三封，明日再来");
    await env.DB.prepare("INSERT INTO yz_shelf (email, alias, station, title, theme, body, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
      .bind(auth.email, p.alias, p.station, title, theme, text, now).run();
  },

  async delete_shelf(env, auth, body) {
    await env.DB.prepare("DELETE FROM yz_shelf WHERE id = ?1 AND email = ?2").bind(Number(body.id), auth.email).run();
  },

  async send_letter(env, auth, body, now) {
    const p = joined(auth);
    const D = dayMs(env);
    const title = oneLine(body.title, 21);
    const text = cleanStr(body.body, 301);
    const theme = THEMES.includes(body.theme) ? body.theme : THEMES[0];
    if (!text) fail("信纸还空着，先写几句");
    if (text.length > 300) fail("一笺限 300 字");
    if (title.length > 20) fail("题目限 20 字");
    if (badText(title, text)) fail("信里不留外链、联系方式与不合驿规的字眼");
    const toStation = Number(body.toStation);
    if (!(Number.isInteger(toStation) && toStation >= 0 && toStation <= 24)) fail("还没选投往哪一驿");
    if (toStation === p.station && !body.replyAlias) {
      // 同驿也可以寄，但随机 residents 会排除自己；若同驿无别人则落给驿丞
    }
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_letters WHERE from_email = ?1 AND sent_at >= ?2 AND lost_hop IS NULL AND is_reply = 0").bind(auth.email, dayStart(now)).first();
    // 统计今日所有寄出（含会丢的）：
    const c2 = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_letters WHERE from_email = ?1 AND sent_at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c2 && c2.c >= 3) fail("今日已寄三封，明日再来");

    const hops = hopsOf(p.station, toStation);
    const path = pathBetween(p.station, toStation);
    const pick = pickStamps(safeJson(p.stamps, {}), hops);
    if (!pick) fail("邮票不够，去行囊里的邮册补票");
    const stampDenoms = pick.used;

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
      // 真人居民优先：近 14 天来过、今天收信最少
      const since = now - 14 * REAL_DAY;
      const residents = await env.DB.prepare("SELECT email, alias FROM yz_players WHERE station = ?1 AND alias IS NOT NULL AND email <> ?2 AND last_seen >= ?3").bind(toStation, auth.email, since).all();
      if (residents.results && residents.results.length) {
        let best = null, bestCount = 1e9;
        for (const r of residents.results) {
          const cnt = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_letters WHERE to_email = ?1 AND sent_at >= ?2").bind(r.email, dayStart(now)).first();
          const n = cnt ? cnt.c : 0;
          if (n < bestCount || (n === bestCount && rnd(2) === 0)) { best = r; bestCount = n; }
        }
        toEmail = best.email; toAlias = best.alias; toNpc = 0;
      } else {
        toNpc = 1;
        if (toStation === 24) toAlias = "总驿丞";
        else toAlias = rnd(10) < 7 ? STATIONS[toStation].resident : STATIONS[toStation].jie + "驿丞";
      }
    }

    // 丢信：5%；开发环境可用 forceLose 保底体验
    let lostHop = null;
    if (env.YZ_DEV === "1" && body.forceLose) lostHop = 1;
    else if (rnd(100) < 5) lostHop = 1 + rnd(hops);

    // 扣邮票
    await env.DB.prepare("UPDATE yz_players SET stamps = ?1 WHERE email = ?2").bind(JSON.stringify(pick.stock), auth.email).run();

    await env.DB.prepare("INSERT INTO yz_letters (from_email, from_alias, from_station, to_email, to_alias, to_station, to_npc, is_reply, title, theme, body, postage, stamp_denoms, sent_at, hops, path, lost_hop, state) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 'transit')")
      .bind(auth.email, p.alias, p.station, toEmail, toAlias, toStation, toNpc, title, theme, text, hops, JSON.stringify(stampDenoms), now, hops, JSON.stringify(path), lostHop).run();
  },

  async read_letter(env, auth, body, now) {
    await env.DB.prepare("UPDATE yz_letters SET read_at = COALESCE(read_at, ?1) WHERE id = ?2 AND to_email = ?3").bind(now, Number(body.id), auth.email).run();
  },

  async pick_lost(env, auth, body, now) {
    joined(auth);
    const D = dayMs(env);
    const item = await env.DB.prepare("SELECT * FROM yz_lost WHERE id = ?1").bind(Number(body.id)).first();
    if (!item) fail("这封信已被人拾走了");
    if (now < item.pickable_at) fail("封存中，三日后方可拾");
    if (item.from_email === auth.email) fail("自己丢的信，不能自己拾");
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_picked WHERE email = ?1 AND picked_at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 2) fail("今日已拾两封，明日再来");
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
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_picked WHERE email = ?1 AND picked_at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 2) fail("今日已拾两封，明日再来");
    let extra = "";
    if (mode === "forward") {
      extra = oneLine(body.extra, 31);
      if (!extra) fail("续一句再送，或选原样送达");
      if (extra.length > 30) fail("续句限 30 字");
      if (badText(extra)) fail("不留外链、联系方式与不合驿规的字眼");
    }
    const del = await env.DB.prepare("DELETE FROM yz_lost WHERE id = ?1").bind(id).run();
    if (!del.meta || !del.meta.changes) fail("这封信已被人拾走了");
    const rem = hopsOf(item.station, item.to_station);
    const arriveAt = now + rem * D;
    await env.DB.prepare("INSERT INTO yz_picked (email, lost_id, mode, extra, from_alias, from_station, to_alias, to_station, picked_at, arrive_at, done) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,0)")
      .bind(auth.email, id, mode, extra, item.from_alias, item.from_station, item.to_alias, item.to_station, now, arriveAt).run();
    if (mode === "burn") {
      if (item.letter_id) await env.DB.prepare("UPDATE yz_letters SET state = 'burned' WHERE id = ?1 AND state = 'lost'").bind(item.letter_id).run();
      return;
    }
    // 续笔或原样送达：把信重新托出去
    if (item.letter_id) await env.DB.prepare("UPDATE yz_letters SET state = 'rescued' WHERE id = ?1 AND state = 'lost'").bind(item.letter_id).run();
    await env.DB.prepare("UPDATE yz_players SET coins = coins + 1 WHERE email = ?1").bind(auth.email).run();
    const path = pathBetween(item.station, item.to_station);
    const toNpc = item.to_email ? 0 : 1;
    await env.DB.prepare("INSERT INTO yz_letters (from_email, from_alias, from_station, to_email, to_alias, to_station, to_npc, is_reply, title, theme, body, postage, stamp_denoms, sent_at, hops, path, state, extra, extra_by, extra_station, reply_done) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, 'transit', ?16, ?17, ?18, 0)")
      .bind(item.from_email, item.from_alias, item.from_station, item.to_email, item.to_alias, item.to_station, toNpc, item.title || "", item.theme || "", item.body, rem, JSON.stringify([item.stamp_denom || 1]), now, rem, JSON.stringify(path), extra, p.alias, item.station).run();
  },

  async post_wall(env, auth, body, now) {
    const p = joined(auth);
    const station = Number(body.station);
    if (!(Number.isInteger(station) && station >= 0 && station <= 24)) fail("没有这一驿");
    const text = oneLine(body.text, 41);
    if (!text) fail("先写一句");
    if (text.length > 40) fail("题壁限 40 字");
    if (badText(text)) fail("题壁不留外链、联系方式与不合驿规的字眼");
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_walls WHERE email = ?1 AND at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 3) fail("今日题壁已三处，明日再来");
    await env.DB.prepare("INSERT INTO yz_walls (email, alias, station, text, at) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(auth.email, p.alias, station, text, now).run();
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
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_tea WHERE email = ?1 AND at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 2) fail("今日已发起两场闲谈，明日再来");
    await env.DB.prepare("INSERT INTO yz_tea (email, alias, station, shed, title, body, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
      .bind(auth.email, p.alias, p.station, shed, title, text, now).run();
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
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_tea_replies WHERE email = ?1 AND at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 8) fail("今日回应已八条，明日再来");
    await env.DB.prepare("INSERT INTO yz_tea_replies (topic_id, email, alias, station, text, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(topicId, auth.email, p.alias, p.station, text, now).run();
  },

  async journal_add(env, auth, body, now) {
    joined(auth);
    const text = cleanStr(body.text, 201);
    if (!text) fail("先写几句");
    if (text.length > 200) fail("手记限 200 字");
    if (badText(text)) fail("手记里不留外链、联系方式与不合驿规的字眼");
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_journal WHERE email = ?1 AND at >= ?2").bind(auth.email, dayStart(now)).first();
    if (c && c.c >= 5) fail("今日手记已五则，明日再来");
    await env.DB.prepare("INSERT INTO yz_journal (email, text, at) VALUES (?1, ?2, ?3)").bind(auth.email, text, now).run();
  },

  async journal_delete(env, auth, body) {
    await env.DB.prepare("DELETE FROM yz_journal WHERE id = ?1 AND email = ?2").bind(Number(body.id), auth.email).run();
  },

  async buy_stamp(env, auth, body, now) {
    const p = auth.player;
    const denom = Number(body.denom);
    if (!KS.includes(denom)) fail("没有这种邮票");
    if (!p.alias) fail("先落户");
    if ((p.coins || 0) < denom) fail("铜钱不够，去驿市卖些收成");
    const stamps = safeJson(p.stamps, {});
    stamps[denom] = (stamps[denom] || 0) + 1;
    await env.DB.prepare("UPDATE yz_players SET coins = coins - ?1, stamps = ?2 WHERE email = ?3").bind(denom, JSON.stringify(stamps), auth.email).run();
  },

  async sell(env, auth, body, now) {
    const p = auth.player;
    if (!p.alias) fail("先落户");
    const kind = body.kind === "dish" ? "dish" : "crop";
    const id = String(body.id || "");
    if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) fail("没有这件收成");
    if (kind === "crop" && !CROP_NAMES[id]) fail("没有这件收成");
    if (kind === "dish" && !DISH_NAMES[id]) fail("没有这件收成");
    const gain = kind === "dish" ? 6 : cropGain(id);
    const today = dayKey(now);
    let count = p.sold_day === today ? (p.sold_count || 0) : 0;
    if (count >= 20) fail("今日驿市已收满 20 份，明日再来");
    const row = await env.DB.prepare("SELECT data FROM gyj_saves WHERE email = ?1").bind(auth.email).first();
    if (!row || !row.data) fail("还没读到这个邮箱的归云居存档，先回归云居种一季再来");
    let data;
    try { data = JSON.parse(row.data); } catch (e) { fail("归云居存档读不出来，先回归云居看一眼"); }
    const box = kind === "dish" ? (data && data.dishes) : (data && data.warehouse);
    if (!box || (Math.floor(Number(box[id]) || 0)) < 1) fail("归云居仓里已经没有这一样了");
    /* 直接从归云居存档扣 1 份（不靠前端报数），并原子校验余额，防并发超卖 */
    const path = "$." + (kind === "dish" ? "dishes" : "warehouse") + '."' + id + '"';
    let upd;
    try {
      upd = await env.DB.prepare("UPDATE gyj_saves SET data = json_set(data, ?1, json_extract(data, ?1) - 1), rev = rev + 1, updated_at = ?2 WHERE email = ?3 AND json_extract(data, ?1) >= 1")
        .bind(path, now, auth.email).run();
    } catch (e) { fail("归云居存档读不出来，先回归云居看一眼"); }
    if (!upd.meta || !upd.meta.changes) fail("归云居仓里已经没有这一样了");
    count += 1;
    await env.DB.prepare("UPDATE yz_players SET coins = coins + ?1, sold_day = ?2, sold_count = ?3 WHERE email = ?4").bind(gain, today, count, auth.email).run();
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
    const kind = String(body.kind || "");
    const id = Number(body.id);
    const map = { note: ["yz_notes", "notes"], shelf: ["yz_shelf", "shelf"], wall: ["yz_walls", "wall"], tea: ["yz_tea", "tea"], tea_reply: ["yz_tea_replies", "tea_reply"] };
    if (!map[kind] || !Number.isInteger(id)) fail("举报对象不对");
    const table = map[kind][0];
    const row = await env.DB.prepare(`SELECT * FROM ${table} WHERE id = ?1 AND status = 'ok'`).bind(id).first();
    if (!row) fail("这条内容已不在了");
    if (row.email === auth.email) fail("不用举报自己写的话");
    await env.DB.prepare("INSERT OR IGNORE INTO yz_reports (kind, ref_id, reporter, reason, at) VALUES (?1, ?2, ?3, ?4, ?5)")
      .bind(kind, id, auth.email, oneLine(body.reason, 40), now).run();
    const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM yz_reports WHERE kind = ?1 AND ref_id = ?2").bind(kind, id).first();
    if (c && c.c >= 3) await env.DB.prepare(`UPDATE ${table} SET status = 'hidden' WHERE id = ?1`).bind(id).run();
  }
};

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
