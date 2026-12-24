/**
 * 归云集 · 归云居「山居手记」AI 小记接口（Cloudflare Pages Functions + D1）
 *
 * POST /api/guiyun-event  { day, term, hou, wx, season, recent: [...] }
 *   → { ok, day, events: ["…"], items: [{ t, at }], total, nextAt, source: "db" | "ai" }
 *
 * 每天按北京时间随机排 4–6 个时刻（06:30–23:00），第一次请求时把全天小记一次写好存 D1 表 gyj_events；
 * 接口只返回已到时刻的小记，未到的保留在库里，所有访客共用同一份时间表。
 * 模型用智谱 glm-5.3-flash（reasoning_effort=low）。
 * 没配 ZHIPU_API_KEY 或模型调用失败时返回 5xx，前端回落到内置句库。
 */

const SITE_HOSTS = new Set([
  "www.guiyun.org",
  "guiyun.org",
  "guiyunji.pages.dev",
  "localhost",
  "127.0.0.1",
]);

const TERMS = new Set([
  "立春", "雨水", "惊蛰", "春分", "清明", "谷雨",
  "立夏", "小满", "芒种", "夏至", "小暑", "大暑",
  "立秋", "处暑", "白露", "秋分", "寒露", "霜降",
  "立冬", "小雪", "大雪", "冬至", "小寒", "大寒",
]);
const WX = { sunny: "晴", cloudy: "阴", rain: "雨", snow: "雪" };
const SEASON = { spring: "春", summer: "夏", autumn: "秋", winter: "冬" };
const HOU = ["初候", "二候", "三候"];

const MODEL = "glm-5.3-flash";
const ZHIPU_API = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const MAX_BODY = 8 * 1024;
const DAY = 86400000;
const TZ8 = 8 * 3600000;
const HOUR = 3600000;

function corsHeaders(request) {
  const h = { Vary: "Origin" };
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (SITE_HOSTS.has(host) || host.endsWith(".guiyunji.pages.dev")) {
        h["Access-Control-Allow-Origin"] = origin;
        h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
        h["Access-Control-Allow-Headers"] = "Content-Type";
        h["Access-Control-Max-Age"] = "86400";
      }
    } catch {}
  }
  return h;
}

function json(data, status, request) {
  const headers = Object.assign(
    { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    request ? corsHeaders(request) : {}
  );
  return new Response(JSON.stringify(data), { status, headers });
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

function dayNum(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
}

function bjToday() {
  return new Date(Date.now() + TZ8).toISOString().slice(0, 10);
}

function dayStartMs(dn) {
  return dn * DAY - TZ8;
}

/* 把当天 06:30–23:00 按条数分段，每段里随机取一个时刻；段首尾各留 20% 余量，避免几则挤在一起 */
function planTimes(dn, count) {
  const base = dayStartMs(dn);
  const startOff = 6.5 * HOUR;
  const endOff = 23 * HOUR;
  const seg = (endOff - startOff) / count;
  const margin = seg * 0.2;
  const out = [];
  for (let i = 0; i < count; i++) {
    const lo = startOff + i * seg + margin;
    const hi = startOff + (i + 1) * seg - margin;
    out.push(base + Math.floor(lo + Math.random() * (hi - lo)));
  }
  return out;
}

function buildPrompt({ day, count, term, hou, wx, season, recent }) {
  const recentText = recent.length
    ? "，也不要和这些最近写过的句子重复：" + recent.join("；")
    : "";
  return (
    "你在为网站「归云居」写今天一天的山居手记。归云居是一个按真实二十四节气过日子的山居小院：" +
    "有四畦菜地、一口荷塘、一间瓦顶小屋、一棵柿子树、一张石桌两把竹椅、木篱笆和一只鹤。\n" +
    `今天是 ${day}，${term}，${HOU[hou]}，天气：${WX[wx]}，季节：${SEASON[season]}。\n` +
    `请按从清晨到入夜的顺序写 ${count} 则「山居手记」，每则一句话，16到34个字，` +
    "分别写一天里不同时段（清晨、上午、午后、黄昏、入夜等）院子里或山居生活里的一个小场景、小动静或小发现，" +
    "语言要淡而有味，可以带一点物候、农事、草木或吃食。\n" +
    "要求：不要都写同一刻；不要出现现代物品和现代词汇（手机、电灯、汽车、电视等）；" +
    "不要解释、不要标题、不要编号、不要引号；不要用「我」；各则不要重复" + recentText + "。\n" +
    `只输出 JSON 数组，包含 ${count} 个字符串，例如 ["……","……"]。`
  );
}

function parseEvents(content, limit) {
  const out = [];
  const txt = String(content || "").trim();
  if (!txt) return out;
  const m = /\[[\s\S]*\]/.exec(txt);
  let arr = null;
  if (m) {
    try {
      arr = JSON.parse(m[0]);
    } catch {}
  }
  if (!Array.isArray(arr)) {
    arr = txt.replace(/^```[a-zA-Z]*\s*|\s*```$/g, "").split(/\n+/);
  }
  for (const raw of arr) {
    let s = String(raw == null ? "" : raw)
      .replace(/<[^>]*>/g, "")
      .replace(/[\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    s = s
      .replace(/^[\s"'“”‘’「」《》\-–—\d.、]+/, "")
      .replace(/["'“”‘’]+$/, "")
      .trim();
    if (s.length < 8 || s.length > 48) continue;
    if (out.indexOf(s) >= 0) continue;
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

async function callZhipu(apiKey, prompt) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 22000);
  try {
    const resp = await fetch(ZHIPU_API, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.9,
        max_tokens: 900,
        reasoning_effort: "low",
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) return "";
    const data = await resp.json();
    return data?.choices?.[0]?.message?.content || "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

async function writeNotes(apiKey, params) {
  const out = [];
  for (let attempt = 0; attempt < 2 && out.length < params.count; attempt++) {
    const need = params.count - out.length;
    const prompt = buildPrompt({
      ...params,
      count: need,
      recent: params.recent.concat(out),
    });
    const content = await callZhipu(apiKey, prompt);
    const got = parseEvents(content, need);
    for (const t of got) {
      if (out.indexOf(t) < 0) out.push(t);
      if (out.length >= params.count) break;
    }
  }
  return out.slice(0, params.count);
}

/* 读取 D1 里某天的 payload：新格式 { v:2, events:[{t,at}] }；兼容旧的字符串数组 */
function isLegacyPayload(raw) {
  try {
    return Array.isArray(JSON.parse(raw));
  } catch {
    return false;
  }
}

function parseStored(raw, dn, createdAt) {
  let val;
  try {
    val = JSON.parse(raw);
  } catch {
    return [];
  }
  const base = dayStartMs(dn);
  const items = [];
  if (Array.isArray(val)) {
    /* 旧的一天两则：只做兼容展示，新的一天会重排 4–6 个时刻 */
    const created = Number(createdAt) || 0;
    const seedAt = created >= base && created < base + DAY ? created : base + 7 * HOUR;
    for (let i = 0; i < val.length; i++) {
      const t = String(val[i] == null ? "" : val[i]).trim().slice(0, 80);
      if (!t) continue;
      items.push({ t, at: Math.min(base + DAY - 60000, seedAt + i * 60000) });
    }
  } else if (val && Array.isArray(val.events)) {
    for (const e of val.events) {
      if (!e) continue;
      const t = String(e.t == null ? "" : e.t).replace(/<[^>]*>/g, "").trim().slice(0, 80);
      const at = Math.floor(+e.at || 0);
      if (!t || !at) continue;
      items.push({ t, at });
    }
  }
  items.sort((a, b) => a.at - b.at);
  return items;
}

function eventResponse(day, items, now, source, request) {
  const due = [];
  const future = [];
  for (const e of items) {
    if (e.at <= now) due.push(e);
    else future.push(e);
  }
  return json(
    {
      ok: true,
      day,
      events: due.map((e) => e.t),
      items: due,
      total: items.length,
      nextAt: future.length ? future[0].at : null,
      source,
    },
    200,
    request
  );
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function onRequestPost({ request, env }) {
  if (!originAllowed(request)) return json({ ok: false, error: "forbidden" }, 403, request);

  const ctype = (request.headers.get("content-type") || "").toLowerCase();
  if (!ctype.includes("application/json")) {
    return json({ ok: false, error: "需要 application/json", code: "bad_ctype" }, 415, request);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return json({ ok: false, error: "请求过大", code: "too_large" }, 413, request);
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "请求格式错误", code: "bad_json" }, 400, request);
  }

  const day = String(body?.day || "");
  const dn = dayNum(day);
  const today = dayNum(bjToday());
  if (dn === null || today === null || Math.abs(dn - today) > 1) {
    return json({ ok: false, error: "只给今天前后一天写小记", code: "bad_day" }, 400, request);
  }
  const term = String(body?.term || "");
  const wx = String(body?.wx || "");
  const season = String(body?.season || "");
  const hou = Number(body?.hou);
  if (!TERMS.has(term) || !WX[wx] || !SEASON[season] || !(hou >= 0 && hou <= 2)) {
    return json({ ok: false, error: "参数不对", code: "bad_params" }, 400, request);
  }
  const recent = [];
  if (Array.isArray(body?.recent)) {
    for (const r of body.recent.slice(0, 12)) {
      const s = String(r == null ? "" : r)
        .replace(/[\u0000-\u001f<>]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 48);
      if (s) recent.push(s);
    }
  }

  const now = Date.now();

  /* 当天已有安排就按时间返回：只发已到时刻的小记，未到点的留在库里，全站共用 */
  let legacyToday = false;
  try {
    const row = await env.DB.prepare("SELECT payload, created_at FROM gyj_events WHERE day = ?1")
      .bind(day)
      .first();
    if (row?.payload) {
      const items = parseStored(row.payload, dn, row.created_at);
      if (items.length) {
        if (isLegacyPayload(row.payload) && dn === today) legacyToday = true;
        else return eventResponse(day, items, now, "db", request);
      }
    }
  } catch {}

  const apiKey = env.ZHIPU_API_KEY || "";
  if (!apiKey) {
    return json({ ok: false, error: "未配置模型密钥", code: "no_key" }, 503, request);
  }

  const count = 4 + Math.floor(Math.random() * 3);
  const texts = await writeNotes(apiKey, { day, count, term, hou, wx, season, recent });
  if (texts.length < 2) {
    return json({ ok: false, error: "模型没给出可用的小记", code: "bad_output" }, 502, request);
  }

  const slots = planTimes(dn, texts.length);
  const items = texts
    .map((t, i) => ({ t, at: slots[i] }))
    .sort((a, b) => a.at - b.at);

  try {
    /* 今天若还是旧的“一天两则”记录，第一次请求时换成新的 4–6 个随机时刻 */
    if (legacyToday) {
      await env.DB.prepare("DELETE FROM gyj_events WHERE day = ?1").bind(day).run();
    }
    await env.DB.prepare(
      "INSERT INTO gyj_events(day, payload, model, created_at) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(day) DO NOTHING"
    )
      .bind(day, JSON.stringify({ v: 2, events: items }), MODEL, now)
      .run();
    const saved = await env.DB.prepare("SELECT payload, created_at FROM gyj_events WHERE day = ?1")
      .bind(day)
      .first();
    if (saved?.payload) {
      const stored = parseStored(saved.payload, dn, saved.created_at);
      if (stored.length) return eventResponse(day, stored, now, "db", request);
    }
  } catch {}

  return eventResponse(day, items, now, "ai", request);
}

export async function onRequest() {
  return json({ ok: false, error: "method_not_allowed" }, 405);
}
