/**
 * 归云集 · 归云居「山居手记」AI 小记接口（Cloudflare Pages Functions + D1）
 *
 * POST /api/guiyun-event  { day }
 *   → { ok, day, events: ["…"], items: [{ t, at }], total, nextAt, source: "db" | "ai" | "ai_uncached" }
 *
 * 节气 / 候 / 季节 / 天气一律由服务端按 day（北京时间）计算，客户端传的 term/season/hou/wx 一律忽略；
 * recent 不进模型 prompt，只在生成后剔除与最近句完全重复的句子。
 * 只给今天（day === bjToday()）生成并写入 gyj_events；其他日期未命中缓存返回 404 no_cache 由前端本地兜底。
 * 生成锁 ai_gen:<day> 5 分钟最多 1 次；IP 每天 10 次、全局每天 30 次触发上限；DB 读异常直接 503 不调模型。
 */

const SITE_HOSTS = new Set([
  "www.guiyun.org",
  "guiyun.org",
  "guiyunji.pages.dev",
  "localhost",
  "127.0.0.1",
]);

const ORDER = [
  "立春", "雨水", "惊蛰", "春分", "清明", "谷雨",
  "立夏", "小满", "芒种", "夏至", "小暑", "大暑",
  "立秋", "处暑", "白露", "秋分", "寒露", "霜降",
  "立冬", "小雪", "大雪", "冬至", "小寒", "大寒",
];
const WX = { sunny: "晴", cloudy: "阴", rain: "雨", snow: "雪" };
const SEASON = { spring: "春", summer: "夏", autumn: "秋", winter: "冬" };
const HOU = ["初候", "二候", "三候"];

const MODEL = "glm-5.3-flash";
const ZHIPU_API = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
const MAX_BODY = 8 * 1024;
const DAY = 86400000;
const TZ8 = 8 * 3600000;
const HOUR = 3600000;

const TERM_T0 = 1704067200000;
const TERM_TZ8 = 8 * 3600000;
const TERM_D = 86400000;
const TERM_RAW = [
  [7009,22,19728],[28207,23,19742],[49467,0,19757],[70813,1,19772],[92302,2,19787],[113946,3,19802],[135782,4,19817],[157799,5,19832],
  [180010,6,19848],[202379,7,19863],[224889,8,19879],[247491,9,19895],[270140,10,19910],[292784,11,19926],[315369,12,19942],[337855,13,19957],
  [360191,14,19973],[382363,15,19988],[404339,16,20004],[426134,17,20019],[447740,18,20034],[469196,19,20049],[490517,20,20063],[511760,21,20078],
  [532952,22,20093],[554160,23,20108],[575410,0,20122],[596766,1,20137],[618247,2,20152],[639901,3,20167],[661728,4,20182],[683756,5,20198],
  [705957,6,20213],[728334,7,20229],[750836,8,20244],[773442,9,20260],[796084,10,20276],[818729,11,20291],[841311,12,20307],[863793,13,20323],
  [886131,14,20338],[908299,15,20354],[930281,16,20369],[952070,17,20384],[973684,18,20399],[995135,19,20414],[1016464,20,20429],[1037703,21,20443],
  [1058903,22,20458],[1080105,23,20473],[1101362,0,20488],[1122712,1,20502],[1144199,2,20517],[1165846,3,20532],[1187680,4,20548],[1209699,5,20563],
  [1231909,6,20578],[1254277,7,20594],[1276788,8,20609],[1299385,9,20625],[1322037,10,20641],[1344673,11,20657],[1367263,12,20672],[1389739,13,20688],
  [1412081,14,20703],[1434245,15,20719],[1456229,16,20734],[1478018,17,20749],[1499632,18,20764],[1521083,19,20779],[1542413,20,20794],[1563650,21,20809],
  [1584850,22,20823],[1606050,23,20838],[1627306,0,20853],[1648653,1,20868],[1670140,2,20883],[1691785,3,20898],[1713617,4,20913],[1735638,5,20928],
  [1757845,6,20944],[1780218,7,20959],[1802726,8,20975],[1825331,9,20990],[1847977,10,21006],[1870625,11,21022],[1893207,12,21038],[1915694,13,21053],
  [1938028,14,21069],[1960202,15,21084],[1982177,16,21099],[2003973,17,21114],[2025579,18,21129],[2047036,19,21144],[2068358,20,21159],[2089602,21,21174],
  [2110795,22,21189],[2132002,23,21203],[2153251,0,21218],[2174606,1,21233],[2196085,2,21248],[2217737,3,21263],[2239563,4,21278],[2261589,5,21293],
  [2283792,6,21309],[2306170,7,21324],[2328676,8,21340],[2351282,9,21356],[2373930,10,21371],[2396574,11,21387],[2419161,12,21403],[2441641,13,21418],
  [2463982,14,21434],[2486145,15,21449],[2508129,16,21465],[2529913,17,21480],[2551527,18,21495],[2572974,19,21510],[2594305,20,21524],[2615540,21,21539],
  [2636741,22,21554],[2657940,23,21569],[2679200,0,21583],[2700547,1,21598],[2722037,2,21613],[2743681,3,21628],[2765518,4,21643],[2787535,5,21659],
  [2809747,6,21674],[2832115,7,21690],[2854629,8,21705],[2877228,9,21721],[2899882,10,21737],[2922522,11,21752],[2945111,12,21768],[2967591,13,21784],
  [2989931,14,21799],[3012098,15,21815],[3034078,16,21830],[3055868,17,21845],[3077476,18,21860],[3098929,19,21875],[3120253,20,21890],[3141494,21,21904],
  [3162690,22,21919],[3183894,23,21934],[3205148,0,21949],[3226499,1,21963],[3247983,2,21978],[3269632,3,21993],[3291461,4,22009],[3313483,5,22024],
  [3335686,6,22039],[3358061,7,22055],[3380564,8,22070],[3403171,9,22086],[3425815,10,22102],[3448464,11,22118],[3471047,12,22133],[3493536,13,22149],
  [3515872,14,22164],[3538046,15,22180],[3560025,16,22195],[3581820,17,22210],[3603428,18,22225],[3624884,19,22240],[3646207,20,22255],[3667449,21,22270],
  [3688643,22,22284],[3709847,23,22299],[3731098,0,22314],[3752450,1,22329],[3773931,2,22344],[3795580,3,22359],[3817408,4,22374],[3839431,5,22389],
  [3861635,6,22405],[3884007,7,22420],[3906515,8,22436],[3929117,9,22451],[3951768,10,22467],[3974410,11,22483],[3997002,12,22499],[4019483,13,22514],
  [4041830,14,22530],[4063995,15,22545],[4085982,16,22560],[4107769,17,22575],[4129385,18,22590],[4150832,19,22605],[4172162,20,22620],[4193395,21,22635],
  [4214596,22,22650],[4235791,23,22664],[4257048,0,22679],[4278392,1,22694],[4299880,2,22709],[4321521,3,22724],[4343357,4,22739],[4365374,5,22754],
  [4387585,6,22770],[4409955,7,22785],[4432467,8,22801],[4455068,9,22817],[4477720,10,22832],[4500364,11,22848],[4522952,12,22864],[4545438,13,22879],
  [4567777,14,22895],[4589950,15,22910],[4611930,16,22926],[4633726,17,22941],[4655334,18,22956],[4676791,19,22971],[4698113,20,22985],[4719355,21,23000],
  [4740548,22,23015],[4761752,23,23030],[4783001,0,23044],[4804353,1,23059],[4825832,2,23074],[4847482,3,23089],[4869308,4,23104],[4891333,5,23120],
  [4913533,6,23135],[4935910,7,23151],[4958413,8,23166],[4981021,9,23182],[5003664,10,23198],[5026312,11,23213],[5048895,12,23229],[5071381,13,23245],
  [5093720,14,23260],[5115891,15,23276],[5137873,16,23291],[5159667,17,23306],[5181281,18,23321],[5202736,19,23336],[5224064,20,23351],[5245306,21,23365],
  [5266504,22,23380],[5287707,23,23395],[5308961,0,23410],[5330310,1,23424],[5351792,2,23439],[5373437,3,23454],[5395266,4,23470],[5417283,5,23485],
  [5439489,6,23500],[5461856,7,23516],[5484366,8,23531],[5506964,9,23547],[5529617,10,23563],[5552256,11,23579],[5574849,12,23594],[5597327,13,23610],
  [5619673,14,23625],[5641839,15,23641],[5663827,16,23656],[5685616,17,23671],[5707233,18,23686],[5728684,19,23701],[5750016,20,23716],[5771254,21,23731],
  [5792455,22,23745],[5813654,23,23760],[5834911,0,23775],[5856256,1,23790],[5877741,2,23805],[5899382,3,23820],[5921213,4,23835],[5943228,5,23850],
  [5965434,6,23865],[5987803,7,23881],[6010310,8,23897],[6032913,9,23912],[6055561,10,23928],[6078208,11,23944],[6100794,12,23959],[6123284,13,23975],
  [6145622,14,23991],[6167798,15,24006],[6189777,16,24021],[6211576,17,24036],[6233183,18,24051],[6254643,19,24066],[6275965,20,24081],[6297210,21,24096]
];
const TERM_META = {"立春":["spring",[3,4,3,0]],"雨水":["spring",[2,4,4,0]],"惊蛰":["spring",[3,4,3,0]],"春分":["spring",[4,4,2,0]],"清明":["spring",[3,4,3,0]],"谷雨":["spring",[3,3,4,0]],"立夏":["summer",[4,3,3,0]],"小满":["summer",[4,3,3,0]],"芒种":["summer",[4,3,3,0]],"夏至":["summer",[5,3,2,0]],"小暑":["summer",[5,2,3,0]],"大暑":["summer",[5,2,3,0]],"立秋":["autumn",[4,4,2,0]],"处暑":["autumn",[5,3,2,0]],"白露":["autumn",[4,4,2,0]],"秋分":["autumn",[4,4,2,0]],"寒露":["autumn",[4,4,2,0]],"霜降":["autumn",[4,4,2,0]],"立冬":["winter",[3,4,2,1]],"小雪":["winter",[3,4,1,2]],"大雪":["winter",[2,4,1,3]],"冬至":["winter",[3,3,1,3]],"小寒":["winter",[3,3,1,3]],"大寒":["winter",[3,3,1,3]]};

const TERM_LIST = TERM_RAW.map((r) => ({ ts: TERM_T0 + r[0] * 60000, idx: r[1], day: r[2] }));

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
    { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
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

function dayStr(dn) {
  return new Date(dn * DAY).toISOString().slice(0, 10);
}

function dayNum(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const dn = Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
  if (!Number.isFinite(dn) || dayStr(dn) !== s) return null;
  return dn;
}

function bjToday() {
  return new Date(Date.now() + TZ8).toISOString().slice(0, 10);
}

function dayStartMs(dn) {
  return dn * DAY - TZ8;
}

function clientIp(request) {
  const cf = (request.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf;
  const xf = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return xf || "unknown";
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

/* 与前端 termAtDay / weatherForDay 同源：按正午时刻取当前节气，天气按日期确定性加权 */
function termAtDay(dn) {
  const probe = dn * DAY - TZ8 + 12 * HOUR;
  let cur = TERM_LIST[0];
  for (let i = 0; i < TERM_LIST.length; i++) {
    if (TERM_LIST[i].ts <= probe) cur = TERM_LIST[i];
    else break;
  }
  return cur;
}

function hash01(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

function weatherForDay(dn, termName) {
  const meta = TERM_META[termName] || ["winter", [4, 4, 2, 0]];
  const wx = meta[1];
  const keys = ["sunny", "cloudy", "rain", "snow"];
  let total = 0;
  for (let i = 0; i < 4; i++) total += Math.max(0, wx[i] || 0);
  if (!total) return "sunny";
  const r = hash01(dayStr(dn) + "|" + termName) * total;
  let acc = 0;
  for (let k = 0; k < 4; k++) {
    acc += Math.max(0, wx[k] || 0);
    if (r < acc) return keys[k];
  }
  return "sunny";
}

function dayInfo(day) {
  const dn = dayNum(day);
  const t = termAtDay(dn);
  const name = ORDER[t.idx] || "立春";
  const meta = TERM_META[name] || ["winter", [4, 4, 2, 0]];
  const season = SEASON[meta[0]] ? meta[0] : "winter";
  const daysIn = Math.max(0, dn - t.day);
  const hou = Math.min(2, Math.max(0, Math.floor(daysIn / 5)));
  return { term: name, season, hou, wx: weatherForDay(dn, name) };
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

function buildPrompt({ day, count, term, hou, wx, season }) {
  return (
    "你在为网站「归云居」写今天一天的山居手记。归云居是一个按真实二十四节气过日子的山居小院：" +
    "有四畦菜地、一口荷塘、一间瓦顶小屋、一棵柿子树、一张石桌两把竹椅、木篱笆和一只鹤。\n" +
    `今天是 ${day}，${term}，${HOU[hou]}，天气：${WX[wx]}，季节：${SEASON[season]}。\n` +
    `请按从清晨到入夜的顺序写 ${count} 则「山居手记」，每则一句话，16到34个字，` +
    "分别写一天里不同时段（清晨、上午、午后、黄昏、入夜等）院子里或山居生活里的一个小场景、小动静或小发现，" +
    "语言要淡而有味，可以带一点物候、农事、草木或吃食。\n" +
    "要求：不要都写同一刻；不要出现现代物品和现代词汇（手机、电灯、汽车、电视等）；" +
    "不要解释、不要标题、不要编号、不要引号；不要用「我」；各则之间不要重复。\n" +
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

async function writeNotes(apiKey, params, recentSet) {
  /* 单次模型调用：配合 5 分钟生成锁确保一次生成至多打 1 次模型；recent 仅用于生成后剔除重复句 */
  const prompt = buildPrompt({ ...params, count: params.count });
  const content = await callZhipu(apiKey, prompt);
  const got = parseEvents(content, params.count + recentSet.size);
  const out = [];
  for (const t of got) {
    if (recentSet.has(t)) continue;
    if (out.indexOf(t) < 0) out.push(t);
    if (out.length >= params.count) break;
  }
  return out;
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
  const todayStr = bjToday();
  const today = dayNum(todayStr);
  if (dn === null || dayStr(dn) !== day || today === null || Math.abs(dn - today) > 1) {
    return json({ ok: false, error: "日期不对", code: "bad_day" }, 400, request);
  }
  const info = dayInfo(day);
  const recentSet = new Set();
  if (Array.isArray(body?.recent)) {
    for (const r of body.recent.slice(0, 12)) {
      const s = String(r == null ? "" : r)
        .replace(/[\u0000-\u001f<>]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 48);
      if (s) recentSet.add(s);
    }
  }

  const now = Date.now();

  /* 当天已有安排就按时间返回；读库异常直接 503 本地兜底，绝不继续调模型 */
  let legacyToday = false;
  try {
    const row = await env.DB.prepare("SELECT payload, created_at FROM gyj_events WHERE day = ?1")
      .bind(day)
      .first();
    if (row?.payload) {
      const items = parseStored(row.payload, dn, row.created_at);
      if (items.length) {
        if (isLegacyPayload(row.payload) && day === todayStr) legacyToday = true;
        else return eventResponse(day, items, now, "db", request);
      }
    }
  } catch (e) {
    console.error("gyj-event db read failed", e && e.message);
    return json({ ok: false, code: "db_error", error: "手记暂时读不出来" }, 503, request);
  }

  /* 只给今天生成并写缓存；明天/昨天未缓存不消耗模型 */
  if (day !== todayStr) {
    return json({ ok: false, code: "no_cache", error: "这一天还没有小记" }, 404, request);
  }

  const apiKey = env.ZHIPU_API_KEY || "";
  if (!apiKey) {
    return json({ ok: false, error: "未配置模型密钥", code: "no_key" }, 503, request);
  }

  /* 5 分钟原子生成锁：并发请求只有 1 个能进模型路径，其余让前端走本地句库 */
  let locked = false;
  try {
    locked = await hitRate(env, "ai_gen:" + day, 5 * 60 * 1000, 1, now);
  } catch (e) {
    console.error("gyj-event lock failed", e && e.message);
    return json({ ok: false, code: "db_error" }, 503, request);
  }
  if (!locked) {
    return json({ ok: false, code: "generating", error: "手记还在写" }, 202, request);
  }

  try {
    const ipOk = await hitRate(env, "ai_day_ip:" + clientIp(request), DAY, 10, now);
    const globalOk = ipOk ? await hitRate(env, "ai_day_global", DAY, 30, now) : false;
    if (!ipOk || !globalOk) {
      return json({ ok: false, error: "今天的手记先写到这儿，明日再来", code: "rate_limited" }, 429, request);
    }
  } catch (e) {
    console.error("gyj-event quota failed", e && e.message);
    return json({ ok: false, code: "db_error" }, 503, request);
  }

  const count = 4 + Math.floor(Math.random() * 3);
  const texts = await writeNotes(apiKey, { day, count, ...info }, recentSet);
  if (texts.length < 2) {
    return json({ ok: false, error: "模型没给出可用的小记", code: "bad_output" }, 502, request);
  }

  const slots = planTimes(dn, texts.length);
  const items = texts
    .map((t, i) => ({ t, at: slots[i] }))
    .sort((a, b) => a.at - b.at);

  try {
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
  } catch (e) {
    /* 写库失败：已受 5 分钟生成锁保护不会并发重刷模型，本次结果以 no-store 直回当前访客 */
    console.error("gyj-event db write failed", e && e.message);
    return eventResponse(day, items, now, "ai_uncached", request);
  }

  return eventResponse(day, items, now, "ai", request);
}

export async function onRequest(context) {
  return json({ ok: false, error: "method_not_allowed" }, 405, context && context.request);
}
